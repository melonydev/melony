import type {
  ListSessionsResponse,
  MelonyEvent,
  Platform,
  ReadSessionResponse,
  SessionSummary,
  ToolDefinition,
  User,
} from "@melony/core"
import { createAnthropicAdapter } from "./adapters/anthropic.js"
import { createOpenAIAdapter } from "./adapters/openai.js"
import type { PlatformAdapter } from "./adapters/types.js"
import {
  clientSafeError,
  defaultLogger,
  type Expose,
  type Logger,
  visibleEvent,
  visibleMessages,
} from "./redact.js"
import { MemorySessionStore, type SessionRecord, type SessionStore } from "./sessions.js"
import { json, sseResponse } from "./sse.js"
import { executeTool, type Tool, toolDefinitions } from "./tool.js"

/** Which agent to connect to, and how. Shared by `createMelony` and `createVisitorChat`. */
export type AgentOptions = {
  platform: Platform
  /** The agent's ID on the platform. Melony connects to it; it never edits it. */
  agentId: string
  /** The platform API key. Server-side only; it never reaches a browser. */
  apiKey: string
  /** Anthropic: the environment sessions run in (required). */
  environmentId?: string
  /** Optional vault ID, passed when a session is created. Never vault secrets. */
  vaultId?: string
  /** OpenAI: run sessions in an OpenAI-hosted sandbox. Required for `vaultId` on OpenAI. */
  useHostedEnvironment?: boolean
  /** Which session belongs to which user. Defaults to in-memory. */
  sessions?: SessionStore
  /** Override the platform's API base URL. */
  baseURL?: string
  log?: Logger
  /** Advanced: bring your own adapter (tests, custom clients). */
  adapter?: PlatformAdapter
}

export type MelonyOptions<U extends User = User> = AgentOptions & {
  /** Who is asking, from your own auth. Return null to answer 401. */
  user: (request: Request) => U | null | Promise<U | null>
  /** Custom tools this server runs in-process. */
  tools?: Tool<any, U>[]
  /** Show tool calls and/or reasoning in the browser. Both off by default. */
  expose?: Expose
}

export type Melony = {
  /** A standard fetch handler. Mount it under any path, e.g. `/api/assistant/*`. */
  handler: () => (request: Request) => Promise<Response>
  /** Tool definitions in this platform's JSON shape, to add to the agent. */
  toolDefinitions: () => ToolDefinition[]
}

const MAX_MESSAGE_LENGTH = 32_000
const ROUTE = /\/sessions(?:\/([^/]+)(?:\/(messages|cancel))?)?\/?$/

export function createMelony<U extends User = User>(options: MelonyOptions<U>): Melony {
  const log = options.log ?? defaultLogger
  const tools = options.tools ?? []
  checkToolNames(tools)
  const handle = chatHandler<U>({
    adapter: options.adapter ?? createAdapter(options, log),
    store: options.sessions ?? new MemorySessionStore(),
    tools,
    expose: options.expose ?? {},
    log,
    identify: async (request) => {
      try {
        const user = await options.user(request)
        return user?.id ? user : null
      } catch (error) {
        log("user() failed", error instanceof Error ? error.message : String(error))
        return null
      }
    },
  })

  return {
    handler: () => handle,
    toolDefinitions: () => toolDefinitions(tools, options.platform),
  }
}

export function checkToolNames(tools: readonly Tool<any, any>[]) {
  const names = new Set<string>()
  for (const tool of tools) {
    if (names.has(tool.name)) throw new Error(`Two tools are named "${tool.name}".`)
    names.add(tool.name)
  }
}

/** How the shared chat routes find the caller, and what they check before a message. */
export type ChatCore<U extends User> = {
  adapter: PlatformAdapter
  store: SessionStore
  tools: readonly Tool<any, U>[]
  expose: Expose
  log: Logger
  /** The caller, or null for a 401. */
  identify: (request: Request) => Promise<U | null>
  /** Runs before each message is sent. Return a Response (e.g. 429) to refuse it. */
  beforeMessage?: (user: U, request: Request) => Promise<Response | null>
  /** Cap on how many sessions the history list returns. */
  historyLimit?: number
  unauthorized?: string
}

/** The session routes both handlers share: list, read, create, continue, cancel. */
export function chatHandler<U extends User>(core: ChatCore<U>) {
  const { adapter, store, tools, expose, log } = core

  async function* turn(
    user: U,
    request: { sessionId?: string; message: string },
    signal: AbortSignal,
  ): AsyncGenerator<MelonyEvent> {
    try {
      let sessionId = request.sessionId
      if (!sessionId) {
        sessionId = await adapter.createSession()
        const now = new Date().toISOString()
        await store.create({
          id: sessionId,
          userId: user.id,
          title: summarize(request.message, 80),
          preview: summarize(request.message, 140),
          createdAt: now,
          updatedAt: now,
        })
        yield { type: "session", sessionId }
      } else {
        await store.update(sessionId, { updatedAt: new Date().toISOString() })
      }

      const id = sessionId
      const runTool = (call: { id: string; name: string; input: unknown }) =>
        executeTool(tools, call, { user, sessionId: id, signal }, log)

      let lastText = ""
      for await (const event of adapter.runTurn(id, request.message, { runTool, signal })) {
        if (event.type === "text.done" && event.text.trim()) lastText = event.text
        if (event.type === "error") log("Turn error", event.message)
        const visible = visibleEvent(event, expose)
        if (visible) yield visible
      }
      if (lastText) {
        await store.update(id, { preview: summarize(plainText(lastText), 140), updatedAt: new Date().toISOString() })
      }
    } catch (error) {
      if (signal.aborted) return
      log("Turn failed", error instanceof Error ? error.message : String(error))
      yield { type: "error", message: clientSafeError(error) }
    }
  }

  return async (request: Request): Promise<Response> => {
    const match = ROUTE.exec(new URL(request.url).pathname)
    if (!match) return json({ error: "Not found" }, 404)
    const [, rawSessionId, action] = match
    const sessionId = rawSessionId ? decodeURIComponent(rawSessionId) : undefined

    const user = await core.identify(request)
    if (!user) return json({ error: core.unauthorized ?? "Sign in to chat." }, 401)

    try {
      // Every session route checks ownership first. Another user's session is a 404, never a 403.
      let record: SessionRecord | null = null
      if (sessionId) {
        record = await store.get(sessionId)
        if (!record || record.userId !== user.id) return json({ error: "Chat not found." }, 404)
      }

      if (request.method === "GET" && !sessionId) {
        const all = (await store.listByUser(user.id)).map(toSummary)
        const sessions = core.historyLimit ? all.slice(0, core.historyLimit) : all
        return json({ sessions } satisfies ListSessionsResponse)
      }

      if (request.method === "GET" && record && !action) {
        const messages = visibleMessages(await adapter.listMessages(record.id), expose)
        return json({ session: toSummary(record), messages } satisfies ReadSessionResponse)
      }

      if (request.method === "POST" && record && action === "cancel") {
        await adapter.cancelTurn(record.id)
        return new Response(null, { status: 204 })
      }

      const isCreate = request.method === "POST" && !sessionId
      const isContinue = request.method === "POST" && record && action === "messages"
      if (isCreate || isContinue) {
        const message = await readMessage(request)
        if (!message) return json({ error: "Send a message." }, 400)
        if (message.length > MAX_MESSAGE_LENGTH) return json({ error: "That message is too long." }, 413)

        const refused = await core.beforeMessage?.(user, request)
        if (refused) return refused

        const controller = new AbortController()
        request.signal?.addEventListener("abort", () => controller.abort(), { once: true })
        return sseResponse(turn(user, { sessionId: record?.id, message }, controller.signal), controller)
      }

      return json({ error: "Not found" }, 404)
    } catch (error) {
      log("Request failed", error instanceof Error ? error.message : String(error))
      return json({ error: clientSafeError(error) }, 502)
    }
  }
}

export function createAdapter(options: AgentOptions, log: Logger): PlatformAdapter {
  if (!options.agentId?.trim()) throw new Error("createMelony: agentId is required.")
  if (!options.apiKey?.trim()) throw new Error("createMelony: apiKey is required.")

  switch (options.platform) {
    case "anthropic":
      if (!options.environmentId?.trim()) {
        throw new Error("createMelony: Anthropic agents need an environmentId.")
      }
      return createAnthropicAdapter({
        agentId: options.agentId,
        apiKey: options.apiKey,
        environmentId: options.environmentId,
        vaultId: options.vaultId,
        baseURL: options.baseURL,
        log,
      })
    case "openai":
      return createOpenAIAdapter({
        agentId: options.agentId,
        apiKey: options.apiKey,
        useHostedEnvironment: options.useHostedEnvironment,
        vaultId: options.vaultId,
        baseURL: options.baseURL,
        log,
      })
    default:
      throw new Error(`createMelony: platform must be "anthropic" or "openai".`)
  }
}

async function readMessage(request: Request) {
  try {
    const body = (await request.json()) as { message?: unknown }
    return typeof body.message === "string" ? body.message.trim() : ""
  } catch {
    return ""
  }
}

function toSummary({ id, title, preview, createdAt, updatedAt }: SessionRecord): SessionSummary {
  return { id, title, preview, createdAt, updatedAt }
}

/** Markdown marks read as noise in a one-line preview. */
function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|[-*+]|\d+\.|>)\s+/gm, "")
    .replace(/[*_`~]+/g, "")
}

function summarize(text: string, max: number) {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

import type {
  AssistantPart,
  AttachmentUpload,
  ListSessionsResponse,
  Message,
  MelonyEvent,
  Platform,
  ReadSessionResponse,
  SessionSummary,
  StartersResponse,
  ToolDefinition,
  User,
} from "@melony/core"
import { createAnthropicAdapter } from "./adapters/anthropic.js"
import { createOpenAIAdapter } from "./adapters/openai.js"
import type { PlatformAdapter, SessionSettings, TurnInput } from "./adapters/types.js"
import {
  type AttachmentOptions,
  type AttachmentRules,
  attachmentRules,
  type FileChecks,
  bodyLimit,
  readAttachments,
  readJsonBody,
  RequestError,
  storeAttachments,
} from "./attachments.js"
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
import { executeTool, type Tool, toolDefinitions, widgetData } from "./tool.js"

/** Which agent to connect to, and how. */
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

/**
 * How the server knows who is asking. The only thing that differs between an
 * app's signed-in users and a website's anonymous visitors.
 *
 * Usually a function: verify the request's token or cookie with your own auth
 * and return the user, or null to answer 401. For anonymous website visitors,
 * use `visitors({...})`.
 */
export type Auth<U extends User = User> = UserFunction<U> | AuthProvider<U>

export type UserFunction<U extends User> = (request: Request) => U | null | Promise<U | null>

/** The full form of `auth`, for callers that need more than an identity check. */
export type AuthProvider<U extends User = User> = {
  /** Who is asking, or null for a 401. */
  user: UserFunction<U>
  /** Runs around every request: origin checks, CORS headers, extra routes such as a token. */
  handle?: (request: Request, next: (request: Request) => Promise<Response>) => Promise<Response>
  /**
   * Runs before each message is sent. Return a Response (e.g. 429) to refuse it.
   * (Method syntax, so a provider for one kind of user fits `Auth` of a wider one.)
   */
  beforeMessage?(user: U, request: Request, agent: { agentId: string }): Promise<Response | null>
  /** Anonymous callers: replies only (`expose` is ignored) and a shorter history list. */
  anonymous?: boolean
  /** The 401 message. */
  unauthorized?: string
}

/**
 * Messages an empty chat offers as buttons: a fixed list, or a function of who
 * is asking. `lang` is the page's language (`<html lang>`), if it says one.
 */
export type Starters<U extends User = User> =
  | readonly string[]
  | ((user: U, page: { lang?: string }) => readonly string[] | Promise<readonly string[]>)

/** The instructions a user's new chats run with, in place of the agent's own. */
export type Instructions<U extends User = User> = (user: U) => string | Promise<string>

/** Custom tools: one list for everyone, or a function of who is asking. */
export type Tools<U extends User = User> =
  | readonly Tool<any, U>[]
  | ((user: U) => readonly Tool<any, U>[] | Promise<readonly Tool<any, U>[]>)

export type MelonyOptions<U extends User = User> = AgentOptions & {
  /** Who is asking: your own auth as a function, or `visitors({...})` for anonymous website visitors. */
  auth: Auth<U>
  /**
   * Custom tools this server runs in-process. They receive the user `auth` returned.
   * A list must also be on the agent on the platform. A function gives each new chat
   * exactly the tools it returns, in place of every tool on the agent, and is asked
   * again on each message, so a user who lost a tool cannot use it in an old chat.
   */
  tools?: Tools<U>
  /**
   * Instructions for each new chat, by user, in place of the agent's own. Off by
   * default. A chat keeps the ones it started with.
   */
  instructions?: Instructions<U>
  /** Show tool calls and/or reasoning in the browser. Both off by default, and always off for anonymous callers. */
  expose?: Expose
  /**
   * Let users attach files (images, text and, on Anthropic, PDFs). Off by default,
   * and signed-in users only. Files go to the platform with the message, or to your
   * own storage with `store`; Melony never stores them.
   */
  attachments?: true | AttachmentOptions<U>
  /** Messages an empty chat offers as buttons. Text you wrote for users; sent to every browser. Off by default. */
  starters?: Starters<U>
}

export type Melony = {
  /** A standard fetch handler. Mount it under any path, e.g. `/api/assistant/*`. */
  handler: () => (request: Request) => Promise<Response>
  /** Tool definitions in this platform's JSON shape, to add to the agent. Empty when `tools` is a function: each chat gets its own. */
  toolDefinitions: () => ToolDefinition[]
}

const MAX_MESSAGE_LENGTH = 32_000
const ANONYMOUS_HISTORY_LIMIT = 20
const STARTERS_ROUTE = /\/starters\/?$/
const ROUTE = /\/sessions(?:\/([^/]+)(?:\/(messages|cancel))?)?\/?$/

export function createMelony<U extends User = User>(options: MelonyOptions<U>): Melony {
  const log = options.log ?? defaultLogger
  const tools = options.tools ?? []
  if (typeof tools !== "function") checkToolNames(tools)
  if (!options.auth) throw new Error("createMelony: auth is required: who is asking?")
  const auth: AuthProvider<U> = typeof options.auth === "function" ? { user: options.auth } : options.auth
  const agent = { agentId: options.agentId }
  if (auth.anonymous && options.attachments) {
    throw new Error("createMelony: attachments are for signed-in users only, not website visitors.")
  }

  const handle = chatHandler<U>({
    adapter: options.adapter ?? createAdapter(options, log),
    store: options.sessions ?? new MemorySessionStore(),
    tools,
    instructions: options.instructions,
    platform: options.platform,
    attachments: attachmentRules(options.attachments, options.platform),
    starters: options.starters,
    // Anonymous callers see replies only. Not configurable.
    expose: auth.anonymous ? {} : (options.expose ?? {}),
    log,
    historyLimit: auth.anonymous ? ANONYMOUS_HISTORY_LIMIT : undefined,
    unauthorized: auth.unauthorized,
    identify: async (request) => {
      try {
        const user = await auth.user(request)
        return user?.id ? user : null
      } catch (error) {
        log("auth failed", error instanceof Error ? error.message : String(error))
        return null
      }
    },
    beforeMessage: auth.beforeMessage && ((user, request) => auth.beforeMessage!(user, request, agent)),
  })
  const handler = auth.handle ? (request: Request) => auth.handle!(request, handle) : handle

  return {
    handler: () => handler,
    toolDefinitions: () => (typeof tools === "function" ? [] : toolDefinitions(tools, options.platform)),
  }
}

export function checkToolNames(tools: readonly Tool<any, any>[]) {
  const names = new Set<string>()
  for (const tool of tools) {
    if (names.has(tool.name)) throw new Error(`Two tools are named "${tool.name}".`)
    names.add(tool.name)
  }
}

/** How the chat routes find the caller, and what they check before a message. */
export type ChatCore<U extends User> = {
  adapter: PlatformAdapter
  store: SessionStore
  tools: Tools<U>
  instructions?: Instructions<U>
  platform: Platform
  /** Which files a message may carry, or null for none. */
  attachments?: AttachmentRules<U> | null
  starters?: Starters<U>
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

/** The session routes (list, read, create, continue, cancel) and the starters. */
export function chatHandler<U extends User>(core: ChatCore<U>) {
  const { adapter, store, expose, log } = core

  const toolsFor = async (user: U) => {
    if (typeof core.tools !== "function") return core.tools
    const tools = await core.tools(user)
    checkToolNames(tools)
    return tools
  }

  /** What a new chat gets for this user. Any failure here stops the chat: never fall back to the agent's own. */
  const settingsFor = async (user: U, tools: readonly Tool<any, U>[]): Promise<SessionSettings> => {
    const settings: SessionSettings = {}
    if (core.instructions) {
      const instructions = await core.instructions(user)
      if (typeof instructions !== "string" || !instructions.trim()) throw new Error("instructions returned no text.")
      settings.instructions = instructions
    }
    if (typeof core.tools === "function") settings.tools = toolDefinitions(tools, core.platform)
    return settings
  }

  async function* turn(
    user: U,
    request: { sessionId?: string; input: TurnInput },
    signal: AbortSignal,
  ): AsyncGenerator<MelonyEvent> {
    try {
      const tools = await toolsFor(user)
      let sessionId = request.sessionId
      if (!sessionId) {
        sessionId = await adapter.createSession(await settingsFor(user, tools))
        const now = new Date().toISOString()
        const opening = request.input.text || request.input.attachments.map((file) => file.name).join(", ")
        await store.create({
          id: sessionId,
          userId: user.id,
          title: summarize(opening, 80),
          preview: summarize(opening, 140),
          createdAt: now,
          updatedAt: now,
        })
        yield { type: "session", sessionId }
      } else {
        await store.update(sessionId, { updatedAt: new Date().toISOString() })
      }

      const id = sessionId
      const activity = new SideChannel<MelonyEvent>()
      const runTool = async (call: { id: string; name: string; input: unknown }) => {
        const tool = tools.find((candidate) => candidate.name === call.name)
        const label = tool?.label
        if (label) activity.push({ type: "activity", callId: call.id, label })
        try {
          const outcome = await executeTool(tools, call, { user, sessionId: id, signal }, log)
          if (tool?.widget && !outcome.isError) {
            // Parsed from the text the agent got, so a reopened chat draws the same thing.
            activity.push({ type: "widget", callId: call.id, name: tool.widget, data: widgetData(outcome.output) })
          }
          return outcome
        } finally {
          if (label) activity.push({ type: "activity", callId: call.id, label: null })
        }
      }

      let lastText = ""
      for await (const event of activity.merge(adapter.runTurn(id, request.input, { runTool, signal }))) {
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
    const url = new URL(request.url)
    const match = ROUTE.exec(url.pathname)
    const isStarters = !match && request.method === "GET" && STARTERS_ROUTE.test(url.pathname)
    if (!match && !isStarters) return json({ error: "Not found" }, 404)
    const [, rawSessionId, action] = match ?? []
    const sessionId = rawSessionId ? decodeURIComponent(rawSessionId) : undefined

    const user = await core.identify(request)
    if (!user) return json({ error: core.unauthorized ?? "Sign in to chat." }, 401)

    if (isStarters) {
      const lang = url.searchParams.get("lang")?.slice(0, 35) || undefined
      return json({ starters: await readStarters(core.starters, user, lang, log) } satisfies StartersResponse)
    }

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
        const messages = visibleMessages(withWidgets(await adapter.listMessages(record.id), await toolsFor(user)), expose)
        return json({ session: toSummary(record), messages } satisfies ReadSessionResponse)
      }

      if (request.method === "POST" && record && action === "cancel") {
        await adapter.cancelTurn(record.id)
        return new Response(null, { status: 204 })
      }

      const isCreate = request.method === "POST" && !sessionId
      const isContinue = request.method === "POST" && record && action === "messages"
      if (isCreate || isContinue) {
        const body = await readInput(request, core.attachments ?? null)
        if (body instanceof Response) return body

        const refused = await core.beforeMessage?.(user, request)
        if (refused) return refused
        const input: TurnInput = {
          text: body.text,
          attachments: await storeAttachments(body.attachments, core.attachments ?? null, {
            user,
            signal: request.signal ?? new AbortController().signal,
            log,
          }),
        }

        const controller = new AbortController()
        request.signal?.addEventListener("abort", () => controller.abort(), { once: true })
        return sseResponse(turn(user, { sessionId: record?.id, input }, controller.signal), controller)
      }

      return json({ error: "Not found" }, 404)
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status)
      log("Request failed", error instanceof Error ? error.message : String(error))
      return json({ error: clientSafeError(error) }, 502)
    }
  }
}

/** The caller's starters. They are optional, so a failure is logged and leaves the chat without them. */
async function readStarters<U extends User>(
  starters: Starters<U> | undefined,
  user: U,
  lang: string | undefined,
  log: Logger,
): Promise<string[]> {
  try {
    const list = typeof starters === "function" ? await starters(user, { lang }) : (starters ?? [])
    return [...new Set(list.map((text) => text.trim()).filter(Boolean))]
  } catch (error) {
    log("Starters failed", error instanceof Error ? error.message : String(error))
    return []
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

/**
 * Events pushed from outside a stream (a tool starting while the platform is quiet),
 * yielded as soon as they arrive, between the stream's own events.
 */
class SideChannel<T> {
  private queue: T[] = []
  private wake?: () => void

  push(item: T) {
    this.queue.push(item)
    this.wake?.()
  }

  async *merge(source: AsyncIterable<T>): AsyncGenerator<T> {
    const iterator = source[Symbol.asyncIterator]()
    let next = iterator.next()
    try {
      while (true) {
        const pushed = new Promise<null>((resolve) => {
          this.wake = () => resolve(null)
        })
        while (this.queue.length) yield this.queue.shift()!
        const result = await Promise.race([next, pushed])
        if (!result) continue
        if (result.done) break
        next = iterator.next()
        yield result.value
      }
      while (this.queue.length) yield this.queue.shift()!
    } finally {
      this.wake = undefined
      iterator.return?.(undefined)?.catch(() => {})
    }
  }
}

/** The message and its files, or a Response refusing them. */
async function readInput(request: Request, rules: FileChecks | null,
): Promise<{ text: string; attachments: AttachmentUpload[] } | Response> {
  try {
    const body = (await readJsonBody(request, bodyLimit(MAX_MESSAGE_LENGTH, rules))) as {
      message?: unknown
      attachments?: unknown
    } | null
    const text = typeof body?.message === "string" ? body.message.trim() : ""
    const attachments = readAttachments(body?.attachments, rules)
    if (!text && !attachments.length) return json({ error: "Send a message." }, 400)
    if (text.length > MAX_MESSAGE_LENGTH) return json({ error: "That message is too long." }, 413)
    return { text, attachments }
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status)
    throw error
  }
}

/** In history, a widget tool's call becomes its widget, drawn from the result the platform kept. */
export function withWidgets(messages: Message[], tools: readonly Tool<any, any>[]): Message[] {
  const widgets = new Map(tools.flatMap((tool) => (tool.widget ? [[tool.name, tool.widget] as const] : [])))
  if (!widgets.size) return messages
  return messages.map((message) => {
    if (!message.parts || !message.tools) return message
    const calls = new Map(message.tools.map((tool) => [tool.callId, tool]))
    const parts = message.parts.map((part): AssistantPart => {
      if (part.type !== "tool") return part
      const call = calls.get(part.callId)
      const name = call && widgets.get(call.name)
      if (!call || !name || call.status !== "completed" || call.error) return part
      return { type: "widget", callId: part.callId, name, data: widgetData(call.output) }
    })
    return { ...message, parts }
  })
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

import OpenAI from "openai"
import type { AssistantPart, Attachment, Message, MelonyEvent, ToolCall, ToolCallStatus } from "@melony/core"
import { attachmentText, isStored, readStoredNote, storedNote } from "../attachments.js"
import { defaultLogger, type Logger, PlatformError } from "../redact.js"
import type { CustomToolCall, PlatformAdapter, TurnContext, TurnInput } from "./types.js"

export const OPENAI_MESSAGES = {
  invalidKey: "This agent needs a valid OpenAI API key.",
  notFound: "Could not find that OpenAI agent or session.",
  unreachable: "The OpenAI agent could not be reached.",
  rateLimited: "The agent is rate limited right now. Try again shortly.",
  generic: "Something went wrong talking to OpenAI.",
  turnFailed: "The agent turn failed.",
  budgetReached: "This chat reached its OpenAI spending limit.",
  expired: "This chat has ended on OpenAI. Start a new chat.",
  streamClosed: "Stream closed before the turn ended.",
} as const

export type OpenAIAdapterOptions = {
  agentId: string
  apiKey: string
  /** Run sessions in an OpenAI-hosted sandbox (`environment: { type: "openai_hosted" }`). */
  useHostedEnvironment?: boolean
  /** Attach this vault to new sessions. Only with the hosted environment. */
  vaultId?: string
  /** Defaults to https://api.openai.com/v1. Set explicitly so env vars never redirect the key. */
  baseURL?: string
  /** Inject a client (tests, custom fetch). */
  client?: OpenAI
  log?: Logger
}

type JsonRecord = Record<string, unknown>

export function createOpenAIAdapter(options: OpenAIAdapterOptions): PlatformAdapter {
  if (options.vaultId && !options.useHostedEnvironment) {
    throw new Error("OpenAI vaults attach only to hosted sessions. Set useHostedEnvironment: true.")
  }
  const log = options.log ?? defaultLogger
  const api =
    options.client ??
    new OpenAI({
      apiKey: options.apiKey,
      baseURL: options.baseURL ?? "https://api.openai.com/v1",
      organization: null,
      project: null,
    })
  const sessions = api.beta.agents.sessions

  const fail = (error: unknown): never => {
    if (error instanceof PlatformError) throw error
    if (error instanceof OpenAI.APIError) {
      log(`OpenAI HTTP ${error.status ?? "error"}`, error.message.slice(0, 500))
      throw new PlatformError(statusMessage(error))
    }
    log("OpenAI request failed", error instanceof Error ? error.message : String(error))
    throw new PlatformError(OPENAI_MESSAGES.unreachable)
  }

  type InputEvent = Parameters<typeof sessions.events.create>[1]["events"][number]
  const send = (sessionId: string, events: InputEvent[]) => sessions.events.create(sessionId, { events })

  async function* runTurn(
    sessionId: string,
    input: TurnInput,
    context: TurnContext,
  ): AsyncGenerator<MelonyEvent> {
    // Open the stream first, so no event of this turn is missed.
    let stream: AsyncIterable<unknown> & { controller: AbortController }
    try {
      stream = await sessions.events.stream(sessionId, { include_obfuscation: false }, undefined)
    } catch (error) {
      return fail(error)
    }
    const abort = () => stream.controller.abort()
    context.signal.addEventListener("abort", abort, { once: true })

    let actionFailure: unknown
    const handled = new Set<string>()
    const tasks: Promise<void>[] = []

    // Each required action is answered once, in the background, so the stream keeps flowing.
    const answer = (key: string, work: () => Promise<unknown>) => {
      if (handled.has(key)) return
      handled.add(key)
      tasks.push(
        work()
          .then(() => undefined)
          .catch((error) => {
            if (context.signal.aborted) return
            actionFailure = error
            abort()
          }),
      )
    }

    const runFunction = (action: JsonRecord) => {
      const call: CustomToolCall = {
        id: String(action.call_id),
        name: String(action.name ?? ""),
        input: parseArguments(action.arguments),
      }
      answer(`function:${call.id}`, async () => {
        const outcome = await context.runTool(call)
        if (context.signal.aborted) return
        await send(sessionId, [
          {
            type: "agent.session.input.tool_result",
            call_id: call.id,
            turn_id: String(action.turn_id),
            success: !outcome.isError,
            ...(outcome.isError ? { error: outcome.output } : { output: outcome.output }),
          },
        ])
      })
    }

    const handleRequiredActions = (session: JsonRecord | null) => {
      const actions = Array.isArray(session?.required_actions) ? session.required_actions : []
      for (const raw of actions) {
        const action = asRecord(raw)
        if (!action) continue
        if (action.type === "function_call" && typeof action.call_id === "string") {
          runFunction(action)
        } else if (action.type === "mcp_approval_request" && typeof action.request_id === "string") {
          // Approvals are a later step: deny, so the turn never waits on the browser.
          const requestId = action.request_id
          answer(`approval:${requestId}`, () =>
            send(sessionId, [
              {
                type: "agent.session.input.mcp_approval_request_result",
                request_id: requestId,
                response: { type: "mcp_tool_call", decision: "deny" },
              },
            ]),
          )
        } else if (action.type === "computer_use_approval_request" && typeof action.request_id === "string") {
          const requestId = action.request_id
          const kind = asRecord(action.request)?.type
          answer(`approval:${requestId}`, () =>
            send(sessionId, [
              {
                type: "agent.session.input.computer_use_approval_request_result",
                request_id: requestId,
                response:
                  kind === "browser_authentication"
                    ? { type: "browser_authentication", action: "cancel" }
                    : { type: "browser_origin_access", decision: "deny" },
              },
            ]),
          )
        }
      }
    }

    try {
      await send(sessionId, [
        {
          type: "agent.session.input.message",
          input: [{ role: "user", content: userContent(input) }],
        },
      ])
    } catch (error) {
      abort()
      context.signal.removeEventListener("abort", abort)
      return fail(error)
    }

    try {
      for await (const raw of stream) {
        const record = asRecord(raw)
        if (!record) continue
        for (const mapped of mapOpenAIEvent(record)) {
          yield mapped
          if (mapped.type === "turn" || mapped.type === "error") return
        }
        if (record.type === "agent.session.requires_action") handleRequiredActions(asRecord(record.session))
      }
    } catch (error) {
      if (actionFailure !== undefined) return fail(actionFailure)
      if (context.signal.aborted) return
      return fail(error)
    } finally {
      context.signal.removeEventListener("abort", abort)
      abort()
      await Promise.allSettled(tasks)
    }

    if (actionFailure !== undefined) return fail(actionFailure)
    if (context.signal.aborted) return
    yield { type: "error", message: OPENAI_MESSAGES.streamClosed }
  }

  return {
    platform: "openai",

    async createSession(settings = {}) {
      try {
        const session = await sessions.create({
          agent_id: options.agentId,
          // Only for this session. The agent itself never changes.
          ...(settings.instructions === undefined && !settings.tools ? {} : { agent: settings as OpenAI.Beta.Agents.SessionCreateParams.Agent }),
          environment: options.useHostedEnvironment ? { type: "openai_hosted" } : { type: "none" },
          ...(options.vaultId ? { vault_ids: [options.vaultId] } : {}),
          stream: false,
        })
        return session.id
      } catch (error) {
        return fail(error)
      }
    },

    runTurn,

    async cancelTurn(sessionId) {
      try {
        await send(sessionId, [{ type: "agent.session.input.cancel" }])
      } catch (error) {
        fail(error)
      }
    },

    async listMessages(sessionId) {
      const items: JsonRecord[] = []
      try {
        for await (const item of sessions.items.list(sessionId, { order: "asc", limit: 100 })) {
          const record = asRecord(item)
          if (record) items.push(record)
        }
      } catch (error) {
        fail(error)
      }
      return mapItemsToMessages(items)
    },
  }
}

export function mapOpenAIEvent(record: JsonRecord): MelonyEvent[] {
  const events: MelonyEvent[] = []
  switch (record.type) {
    case "agent.session.in_progress":
    case "agent.session.turn.in_progress":
      events.push({ type: "status", status: "in_progress" })
      break
    case "agent.session.turn.output_text.delta":
      events.push({ type: "text.delta", itemId: textPartId(record), delta: String(record.delta ?? "") })
      break
    case "agent.session.turn.output_text.done":
      events.push({ type: "text.done", itemId: textPartId(record), text: String(record.text ?? "") })
      break
    case "agent.session.turn.reasoning_summary_text.delta":
      events.push({ type: "reasoning.delta", itemId: reasoningPartId(record), delta: String(record.delta ?? "") })
      break
    case "agent.session.turn.reasoning_summary_text.done":
      events.push({ type: "reasoning.done", itemId: reasoningPartId(record), text: String(record.text ?? "") })
      break
    case "agent.session.turn.item.added":
    case "agent.session.turn.item.done": {
      const item = asRecord(record.item)
      if (item?.type === "reasoning") {
        events.push({ type: "thinking", active: record.type === "agent.session.turn.item.added" })
        break
      }
      const tool = item ? itemToTool(item) : null
      if (tool) events.push({ type: "tool", tool })
      break
    }
    case "agent.session.turn.completed":
      if (isRootTurn(record)) {
        events.push({ type: "status", status: "idle" }, { type: "turn", outcome: "completed" })
      }
      break
    case "agent.session.turn.cancelled":
      if (isRootTurn(record)) events.push({ type: "turn", outcome: "cancelled" })
      break
    case "agent.session.turn.failed":
      if (isRootTurn(record)) {
        events.push({ type: "status", status: "failed" }, { type: "error", message: OPENAI_MESSAGES.turnFailed })
      }
      break
    case "agent.session.budget_reached":
      events.push({ type: "error", message: OPENAI_MESSAGES.budgetReached })
      break
    case "agent.session.expired":
      events.push({ type: "status", status: "failed" }, { type: "error", message: OPENAI_MESSAGES.expired })
      break
    case "agent.session.failed":
    case "agent.session.environment.failed":
    case "error":
      events.push({ type: "status", status: "failed" }, { type: "error", message: OPENAI_MESSAGES.unreachable })
      break
  }
  return events
}

function itemToTool(item: JsonRecord): ToolCall | null {
  const id = String(item.id ?? "")
  switch (item.type) {
    case "function_call":
      return {
        id,
        callId: String(item.call_id ?? id),
        name: String(item.name ?? "function"),
        arguments: parseArguments(item.arguments),
        status: toolStatus(item.status) ?? "in_progress",
      }
    case "function_call_output": {
      const error = errorText(item.error)
      return {
        id,
        callId: String(item.call_id ?? id),
        name: "",
        output: item.output ?? null,
        error,
        status: error ? "failed" : "completed",
      }
    }
    case "mcp_call": {
      const error = errorText(item.error)
      const label = typeof item.server_label === "string" ? item.server_label.trim() : ""
      const name = String(item.name ?? "mcp")
      const hasResult = error !== null || item.output !== undefined
      return {
        id,
        callId: id,
        name: label ? `${label}/${name}` : name,
        arguments: parseArguments(item.arguments),
        output: item.output,
        error,
        status: error ? "failed" : (toolStatus(item.status) ?? (hasResult ? "completed" : "in_progress")),
      }
    }
    case "message":
    case "reasoning":
      return null
    default: {
      // Other platform tools (web search, command execution, subagents): show them generically.
      const type = String(item.type ?? "")
      if (!/(?:^|_)(?:call|execution)(?:_|$)/.test(type)) return null
      const error = errorText(item.error)
      return {
        id,
        callId: String(item.call_id ?? id),
        name: String(item.name ?? type),
        arguments: item.arguments ?? item.action ?? item.input,
        output: item.output ?? item.result,
        error,
        status: error ? "failed" : (toolStatus(item.status) ?? "in_progress"),
      }
    }
  }
}

export function mapItemsToMessages(items: JsonRecord[]): Message[] {
  const messages: Message[] = []
  const toolLocations = new Map<string, { message: Message; index: number }>()

  const ensureAssistant = (id: string, createdAt: string) => {
    const last = messages.at(-1)
    if (last?.role === "assistant") return last
    const message: Message = { id, role: "assistant", content: "", createdAt, parts: [] }
    messages.push(message)
    return message
  }

  for (const item of items) {
    const createdAt = timestamp(item.created_at) ?? messages.at(-1)?.createdAt ?? ""
    const id = String(item.id ?? `item-${messages.length}`)

    if (item.type === "message" && item.role === "user") {
      const { content, attachments } = readUserContent(item.content)
      if (content || attachments.length) {
        messages.push({ id, role: "user", content, createdAt, ...(attachments.length ? { attachments } : {}) })
      }
      continue
    }

    if (item.type === "message") {
      const content = textContent(item.content)
      if (!content) continue
      if (item.role === "assistant") {
        const message = ensureAssistant(id, createdAt)
        message.parts!.push({ type: "text", id, text: content })
        message.content = message
          .parts!.filter((part): part is Extract<AssistantPart, { type: "text" }> => part.type === "text")
          .map((part) => part.text)
          .join("\n\n")
      }
      continue
    }

    if (item.type === "reasoning") {
      const thought = reasoningSummary(item)
      if (!thought) continue
      const message = ensureAssistant(id, createdAt)
      message.parts!.push({ type: "thought", id, thought })
      message.thinking = [message.thinking, thought].filter(Boolean).join("\n\n")
      continue
    }

    const tool = itemToTool(item)
    if (!tool) continue
    const existing = toolLocations.get(tool.callId)
    if (existing) {
      const current = existing.message.tools![existing.index]!
      existing.message.tools![existing.index] = {
        ...current,
        output: tool.output ?? current.output,
        error: tool.error ?? current.error,
        status: tool.status,
      }
      continue
    }
    const message = ensureAssistant(tool.id, createdAt)
    message.tools ??= []
    const index = message.tools.push(tool) - 1
    message.parts!.push({ type: "tool", callId: tool.callId })
    toolLocations.set(tool.callId, { message, index })
  }

  return messages
}

type UserContent = { type: "input_text"; text: string } | { type: "input_image"; image_url: string }

// OpenAI agent sessions take text and images only, so a text file travels as
// text in this wrapper, which also lets history show it as a file again.
const FILE_TEXT = /^<attachment name="([^"]*)" type="([^"]*)">\n([\s\S]*)\n<\/attachment>$/

/** Files first, then the text. Images as data URLs; text files as wrapped text. */
function userContent(input: TurnInput): UserContent[] {
  const parts = input.attachments.map((file): UserContent => {
    if (isStored(file)) return { type: "input_text", text: storedNote(file) }
    if (file.mediaType.startsWith("image/")) {
      return { type: "input_image", image_url: `data:${file.mediaType};base64,${file.data}` }
    }
    const text = attachmentText(file.data) ?? ""
    return { type: "input_text", text: `<attachment name="${file.name}" type="${file.mediaType}">\n${text}\n</attachment>` }
  })
  if (input.text) parts.push({ type: "input_text", text: input.text })
  return parts
}

function readUserContent(content: unknown): { content: string; attachments: Attachment[] } {
  if (!Array.isArray(content)) return { content: textContent(content), attachments: [] }
  const texts: string[] = []
  const attachments: Attachment[] = []
  for (const part of content) {
    const record = asRecord(part)
    if (record?.type === "input_image") {
      const url = typeof record.image_url === "string" ? record.image_url : ""
      attachments.push({ name: "Image", mediaType: /^data:([^;,]+)/.exec(url)?.[1] ?? "image" })
    } else if (record?.type === "input_text" || record?.type === "output_text") {
      const text = String(record.text ?? "")
      const file = FILE_TEXT.exec(text)
      const stored = readStoredNote(text)
      if (file) attachments.push({ name: file[1]!, mediaType: file[2]! })
      else if (stored) attachments.push(stored)
      else if (text.trim()) texts.push(text)
    }
  }
  return { content: texts.join("\n\n").trim(), attachments }
}

function parseArguments(value: unknown) {
  if (typeof value !== "string") return value ?? {}
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function textContent(content: unknown) {
  if (typeof content === "string") return content.trim()
  if (!Array.isArray(content)) return ""
  return content
    .map((part) => {
      const record = asRecord(part)
      return record && (record.type === "input_text" || record.type === "output_text") ? String(record.text ?? "") : ""
    })
    .filter((text) => text.trim())
    .join("\n\n")
    .trim()
}

function reasoningSummary(item: JsonRecord) {
  if (!Array.isArray(item.summary)) return ""
  return item.summary
    .map((part) => asRecord(part))
    .filter((part) => part?.type === "summary_text" && typeof part.text === "string")
    .map((part) => String(part!.text).trim())
    .filter(Boolean)
    .join("\n\n")
}

function toolStatus(value: unknown): ToolCallStatus | undefined {
  return value === "completed" || value === "failed" || value === "incomplete" || value === "in_progress"
    ? value
    : undefined
}

function errorText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null
  return typeof value === "string" ? value : JSON.stringify(value)
}

function timestamp(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value > 1e12 ? value : value * 1000).toISOString()
  }
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  return undefined
}

function textPartId(record: JsonRecord) {
  return [record.item_id ?? "assistant", record.output_index ?? 0, record.content_index ?? 0].join(":")
}

function reasoningPartId(record: JsonRecord) {
  return [record.item_id ?? "reasoning", record.output_index ?? 0, record.summary_index ?? 0].join(":")
}

function isRootTurn(record: JsonRecord) {
  const subagentId = asRecord(record.turn)?.subagent_id
  return subagentId === null || subagentId === undefined || subagentId === ""
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" ? (value as JsonRecord) : null
}

function statusMessage(error: InstanceType<typeof OpenAI.APIError>) {
  if (error instanceof OpenAI.APIConnectionError) return OPENAI_MESSAGES.unreachable
  if (error instanceof OpenAI.AuthenticationError) return OPENAI_MESSAGES.invalidKey
  if (error instanceof OpenAI.PermissionDeniedError) return OPENAI_MESSAGES.invalidKey
  if (error instanceof OpenAI.NotFoundError) return OPENAI_MESSAGES.notFound
  if (error instanceof OpenAI.RateLimitError) return OPENAI_MESSAGES.rateLimited
  const status = error.status ?? 0
  if (status === 408 || status >= 500) return OPENAI_MESSAGES.unreachable
  return OPENAI_MESSAGES.generic
}

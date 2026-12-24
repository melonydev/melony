import Anthropic from "@anthropic-ai/sdk"
import type {
  BetaManagedAgentsSessionEvent,
  BetaManagedAgentsStreamSessionEvents,
} from "@anthropic-ai/sdk/resources/beta/sessions/events"
import type { AssistantPart, Attachment, Message, MelonyEvent, ToolCall } from "@melony/core"
import { attachmentText, isStored, isTextAttachment, readStoredNote, storedNote } from "../attachments.js"
import { defaultLogger, type Logger, PlatformError } from "../redact.js"
import type { CustomToolCall, PlatformAdapter, SessionSettings, TurnContext, TurnInput } from "./types.js"

export const ANTHROPIC_MESSAGES = {
  invalidKey: "This agent needs a valid Anthropic API key.",
  notFound: "Could not find that Anthropic agent, environment or session.",
  unreachable: "The Anthropic agent could not be reached.",
  rateLimited: "The agent is rate limited right now. Try again shortly.",
  generic: "Something went wrong talking to Anthropic.",
  turnFailed: "The agent turn failed.",
  refused: "The agent declined to respond to that message.",
  budgetReached: "This chat reached its Anthropic session budget.",
  terminated: "This chat has ended on Anthropic. Start a new chat.",
  streamClosed: "Stream closed before the turn ended.",
} as const

// Approvals are a later step. Until then, calls that wait for a person are
// denied, so a session never hangs on a browser that cannot answer.
const DENY_MESSAGE =
  "This app cannot approve tool calls yet. Allow this tool in the agent's permission policy."

export type AnthropicAdapterOptions = {
  agentId: string
  apiKey: string
  environmentId: string
  vaultId?: string
  /** Defaults to https://api.anthropic.com. Set explicitly so env vars never redirect the key. */
  baseURL?: string
  /** Inject a client (tests, custom fetch). */
  client?: Anthropic
  log?: Logger
}

type StreamEvent = BetaManagedAgentsStreamSessionEvents | BetaManagedAgentsSessionEvent
type TurnState = { interrupted: boolean; thinking: boolean }

export function createAnthropicAdapter(options: AnthropicAdapterOptions): PlatformAdapter {
  const log = options.log ?? defaultLogger
  const api =
    options.client ??
    new Anthropic({
      apiKey: options.apiKey,
      authToken: null,
      baseURL: options.baseURL ?? "https://api.anthropic.com",
    })

  const fail = (error: unknown): never => {
    if (error instanceof PlatformError) throw error
    if (error instanceof Anthropic.APIError) {
      log(`Anthropic HTTP ${error.status ?? "error"}`, error.message.slice(0, 500))
      throw new PlatformError(statusMessage(error))
    }
    log("Anthropic request failed", error instanceof Error ? error.message : String(error))
    throw new PlatformError(ANTHROPIC_MESSAGES.unreachable)
  }

  const send = (sessionId: string, events: Parameters<typeof api.beta.sessions.events.send>[1]["events"]) =>
    api.beta.sessions.events.send(sessionId, { events })

  async function* runTurn(
    sessionId: string,
    input: TurnInput,
    context: TurnContext,
  ): AsyncGenerator<MelonyEvent> {
    // Open the stream first: it only carries events emitted after it opens.
    let stream: AsyncIterable<StreamEvent> & { controller: AbortController }
    try {
      stream = await api.beta.sessions.events.stream(sessionId, { event_deltas: ["agent.message", "agent.thinking"] })
    } catch (error) {
      return fail(error)
    }
    const abort = () => stream.controller.abort()
    context.signal.addEventListener("abort", abort, { once: true })

    let toolFailure: unknown
    const started = new Set<string>()
    const waiting = new Map<string, CustomToolCall>()
    const tasks: Promise<void>[] = []

    // Tools run alongside the stream, so parallel calls don't queue behind each other.
    const startTool = (call: CustomToolCall) => {
      if (started.has(call.id)) return
      started.add(call.id)
      waiting.delete(call.id)
      tasks.push(
        (async () => {
          const outcome = await context.runTool(call)
          if (context.signal.aborted) return
          await send(sessionId, [
            {
              type: "user.custom_tool_result",
              custom_tool_use_id: call.id,
              is_error: outcome.isError,
              content: [{ type: "text", text: outcome.output }],
            },
          ])
        })().catch((error) => {
          if (context.signal.aborted) return
          toolFailure = error
          abort()
        }),
      )
    }

    try {
      await send(sessionId, [{ type: "user.message", content: userContent(input) }])
    } catch (error) {
      abort()
      context.signal.removeEventListener("abort", abort)
      return fail(error)
    }

    const state: TurnState = { interrupted: false, thinking: false }
    try {
      for await (const event of stream) {
        for (const mapped of mapAnthropicEvent(event, state)) {
          yield mapped
          if (mapped.type === "turn" || mapped.type === "error") return
        }

        if (event.type === "agent.custom_tool_use") {
          const call = { id: event.id, name: event.name, input: event.input }
          if (event.evaluated_permission === "allow") startTool(call)
          else if (event.evaluated_permission === "ask") await deny(sessionId, event.id)
          // deny: the server closes the call itself.
          // absent: not a decision; run it once an idle lists it as blocking.
          else if (event.evaluated_permission === undefined) waiting.set(call.id, call)
        } else if (
          (event.type === "agent.tool_use" || event.type === "agent.mcp_tool_use") &&
          event.evaluated_permission === "ask"
        ) {
          await deny(sessionId, event.id)
        } else if (
          event.type === "session.status_idle" &&
          event.stop_reason.type === "requires_action"
        ) {
          for (const id of event.stop_reason.event_ids) {
            const call = waiting.get(id)
            if (call) startTool(call)
          }
        }
      }
    } catch (error) {
      if (toolFailure !== undefined) return fail(toolFailure)
      if (context.signal.aborted) return
      return fail(error)
    } finally {
      context.signal.removeEventListener("abort", abort)
      abort()
      await Promise.allSettled(tasks)
    }

    if (toolFailure !== undefined) return fail(toolFailure)
    if (context.signal.aborted) return
    yield { type: "error", message: ANTHROPIC_MESSAGES.streamClosed }
  }

  async function deny(sessionId: string, toolUseId: string) {
    await send(sessionId, [
      { type: "user.tool_confirmation", tool_use_id: toolUseId, result: "deny", deny_message: DENY_MESSAGE },
    ])
  }

  return {
    platform: "anthropic",

    async createSession(settings = {}) {
      try {
        const session = await api.beta.sessions.create({
          agent: sessionAgent(options.agentId, settings),
          environment_id: options.environmentId,
          ...(options.vaultId ? { vault_ids: [options.vaultId] } : {}),
        })
        return session.id
      } catch (error) {
        return fail(error)
      }
    },

    runTurn,

    async cancelTurn(sessionId) {
      try {
        await send(sessionId, [{ type: "user.interrupt" }])
      } catch (error) {
        fail(error)
      }
    },

    async listMessages(sessionId) {
      const events: BetaManagedAgentsSessionEvent[] = []
      try {
        for await (const event of api.beta.sessions.events.list(sessionId)) events.push(event)
      } catch (error) {
        fail(error)
      }
      return mapEventsToMessages(events)
    },
  }
}

/** The agent as it is, or with this session's own instructions and tools. The agent itself never changes. */
function sessionAgent(id: string, { instructions, tools }: SessionSettings) {
  if (instructions === undefined && !tools) return id
  return {
    type: "agent_with_overrides" as const,
    id,
    ...(instructions === undefined ? {} : { system: instructions }),
    ...(tools ? { tools: tools as Anthropic.Beta.Sessions.BetaManagedAgentsAgentWithOverridesParams["tools"] } : {}),
  }
}

export function mapAnthropicEvent(event: StreamEvent, state: TurnState): MelonyEvent[] {
  switch (event.type) {
    case "session.status_running":
    case "session.status_rescheduled":
      return [{ type: "status", status: "in_progress" }]

    // A thinking preview is start-only: the agent.thinking event (or, if the
    // request ends early, its span.model_request_end) closes it.
    case "event_start":
      if (event.event.type !== "agent.thinking" || state.thinking) return []
      state.thinking = true
      return [{ type: "thinking", active: true }]

    case "agent.thinking":
    case "span.model_request_end":
      if (!state.thinking) return []
      state.thinking = false
      return [{ type: "thinking", active: false }]

    case "event_delta":
      if (event.delta.type !== "content_delta" || event.delta.content.type !== "text") return []
      return [
        {
          type: "text.delta",
          itemId: textPartId(event.event_id, event.delta.index ?? 0),
          delta: event.delta.content.text,
        },
      ]

    case "agent.message":
      return event.content.flatMap((block, index): MelonyEvent[] =>
        block.type === "text"
          ? [{ type: "text.done", itemId: textPartId(event.id, index), text: block.text }]
          : [],
      )

    case "agent.tool_use":
    case "agent.mcp_tool_use":
    case "agent.custom_tool_use":
    case "agent.tool_result":
    case "agent.mcp_tool_result":
    case "user.custom_tool_result": {
      const tool = eventToTool(event)
      return tool ? [{ type: "tool", tool }] : []
    }

    case "user.interrupt":
      state.interrupted = true
      return []

    case "session.status_idle":
      switch (event.stop_reason.type) {
        case "requires_action":
          return []
        case "end_turn":
          return [
            { type: "status", status: "idle" },
            { type: "turn", outcome: state.interrupted ? "cancelled" : "completed" },
          ]
        case "refusal":
          return [{ type: "error", message: ANTHROPIC_MESSAGES.refused }]
        case "budget_reached":
          return [{ type: "error", message: ANTHROPIC_MESSAGES.budgetReached }]
        default:
          return [
            { type: "status", status: "failed" },
            { type: "error", message: ANTHROPIC_MESSAGES.turnFailed },
          ]
      }

    case "session.status_terminated":
      return [
        { type: "status", status: "failed" },
        { type: "error", message: ANTHROPIC_MESSAGES.terminated },
      ]

    default:
      // session.error is often retried by the platform; the idle or terminated event decides.
      return []
  }
}

function eventToTool(event: StreamEvent): ToolCall | null {
  switch (event.type) {
    case "agent.tool_use":
    case "agent.custom_tool_use":
      return { id: event.id, callId: event.id, name: event.name, arguments: event.input, status: "in_progress" }
    case "agent.mcp_tool_use":
      return {
        id: event.id,
        callId: event.id,
        name: event.mcp_server_name ? `${event.mcp_server_name}/${event.name}` : event.name,
        arguments: event.input,
        status: "in_progress",
      }
    case "agent.tool_result":
      return toolResult(event.id, event.tool_use_id, event.content, event.is_error)
    case "agent.mcp_tool_result":
      return toolResult(event.id, event.mcp_tool_use_id, event.content, event.is_error)
    case "user.custom_tool_result":
      return toolResult(event.id, event.custom_tool_use_id, event.content, event.is_error)
    default:
      return null
  }
}

function toolResult(
  id: string,
  callId: string,
  content: ReadonlyArray<{ type: string; text?: string }> | null | undefined,
  isError: boolean | null | undefined,
): ToolCall {
  const output = blocksToText(content)
  return {
    id,
    callId,
    name: "",
    output,
    error: isError ? output || "Tool call failed." : null,
    status: isError ? "failed" : "completed",
  }
}

function blocksToText(content: ReadonlyArray<{ type: string; text?: string }> | null | undefined) {
  return (content ?? [])
    .map((block) => (block.type === "text" ? (block.text ?? "") : `[${block.type}]`))
    .filter((text) => text.trim())
    .join("\n\n")
}

type UserContent = Extract<
  Parameters<Anthropic["beta"]["sessions"]["events"]["send"]>[1]["events"][number],
  { type: "user.message" }
>["content"][number]

/** Files first, then the text: the order Claude reads best. */
function userContent(input: TurnInput): UserContent[] {
  const blocks: UserContent[] = input.attachments.map((file): UserContent => {
    if (isStored(file)) return { type: "text", text: storedNote(file) }
    if (file.mediaType.startsWith("image/")) {
      return { type: "image", source: { type: "base64", media_type: file.mediaType, data: file.data } }
    }
    if (isTextAttachment(file.mediaType)) {
      const text = attachmentText(file.data) ?? ""
      return { type: "document", title: file.name, source: { type: "text", media_type: "text/plain", data: text } }
    }
    return { type: "document", title: file.name, source: { type: "base64", media_type: file.mediaType, data: file.data } }
  })
  if (input.text) blocks.push({ type: "text", text: input.text })
  return blocks
}

/** The files in a past user message, by name and type only. */
function userAttachments(content: ReadonlyArray<{ type: string; title?: string | null; source?: unknown; text?: string }>) {
  return content.flatMap((block): Attachment[] => {
    if (block.type === "text") {
      const stored = readStoredNote(block.text ?? "")
      return stored ? [stored] : []
    }
    if (block.type !== "image" && block.type !== "document") return []
    const source = (block.source ?? {}) as { media_type?: unknown }
    const mediaType = typeof source.media_type === "string" ? source.media_type : block.type === "image" ? "image" : ""
    return [{ name: block.title || (block.type === "image" ? "Image" : "Document"), mediaType }]
  })
}

function textPartId(eventId: string, index: number) {
  return `${eventId}:${index}`
}

export function mapEventsToMessages(events: BetaManagedAgentsSessionEvent[]): Message[] {
  const messages: Message[] = []
  const toolLocations = new Map<string, { message: Message; index: number }>()

  const ensureAssistant = (id: string, createdAt: string) => {
    const last = messages.at(-1)
    if (last?.role === "assistant") return last
    const message: Message = { id, role: "assistant", content: "", createdAt, parts: [] }
    messages.push(message)
    return message
  }

  for (const event of events) {
    const createdAt = event.processed_at ?? messages.at(-1)?.createdAt ?? ""

    if (event.type === "user.message") {
      const content = blocksToText(
        event.content.filter((block) => block.type === "text" && !readStoredNote(block.text)),
      )
      const attachments = userAttachments(event.content)
      if (content || attachments.length) {
        messages.push({ id: event.id, role: "user", content, createdAt, ...(attachments.length ? { attachments } : {}) })
      }
      continue
    }

    if (event.type === "agent.message") {
      const message = ensureAssistant(event.id, createdAt)
      event.content.forEach((block, index) => {
        if (block.type !== "text" || !block.text.trim()) return
        message.parts!.push({ type: "text", id: textPartId(event.id, index), text: block.text })
      })
      message.content = message
        .parts!.filter((part): part is Extract<AssistantPart, { type: "text" }> => part.type === "text")
        .map((part) => part.text)
        .join("\n\n")
      continue
    }

    const tool = eventToTool(event)
    if (!tool) continue
    const existing = toolLocations.get(tool.callId)
    if (existing) {
      const current = existing.message.tools![existing.index]!
      existing.message.tools![existing.index] = {
        ...current,
        output: tool.output ?? current.output,
        error: tool.error !== undefined ? tool.error : current.error,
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

function statusMessage(error: InstanceType<typeof Anthropic.APIError>) {
  if (error instanceof Anthropic.APIConnectionError) return ANTHROPIC_MESSAGES.unreachable
  if (error instanceof Anthropic.AuthenticationError) return ANTHROPIC_MESSAGES.invalidKey
  if (error instanceof Anthropic.PermissionDeniedError) return ANTHROPIC_MESSAGES.invalidKey
  if (error instanceof Anthropic.NotFoundError) return ANTHROPIC_MESSAGES.notFound
  if (error instanceof Anthropic.RateLimitError) return ANTHROPIC_MESSAGES.rateLimited
  const status = error.status ?? 0
  if (status === 408 || status >= 500) return ANTHROPIC_MESSAGES.unreachable
  return ANTHROPIC_MESSAGES.generic
}

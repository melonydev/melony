// Types shared by @melony/server and @melony/react. Nothing here runs code
// beyond tiny pure helpers, so the browser bundle stays small.

/** The two hosted agent platforms Melony connects to. No others. */
export type Platform = "anthropic" | "openai"

/** The person using the chat, as the customer's own auth knows them. */
export type User = {
  /** Stable ID from the customer's auth. Sessions are scoped to it. */
  id: string
  [key: string]: unknown
}

export type ToolCallStatus = "in_progress" | "completed" | "failed" | "incomplete"

/** A tool call as the chat shows it. Only sent to browsers when tools are exposed. */
export type ToolCall = {
  id: string
  callId: string
  name: string
  arguments?: unknown
  output?: unknown
  error?: string | null
  status: ToolCallStatus
}

/** Normalized stream events, sent to the browser as SSE `data:` lines. */
export type MelonyEvent =
  | { type: "session"; sessionId: string }
  | { type: "status"; status: "in_progress" | "idle" | "failed" }
  | { type: "text.delta"; itemId: string; delta: string }
  | { type: "text.done"; itemId: string; text: string }
  | { type: "reasoning.delta"; itemId: string; delta: string }
  | { type: "reasoning.done"; itemId: string; text: string }
  | { type: "tool"; tool: ToolCall }
  /** A custom tool with a `label` started (the label) or finished (null). Sent to every browser. */
  | { type: "activity"; callId: string; label: string | null }
  /** The platform says the model started or stopped reasoning. The state only, never the reasoning. Sent to every browser. */
  | { type: "thinking"; active: boolean }
  /** A custom tool with a `widget` finished: its result, for the customer's own component. Sent to every browser. */
  | { type: "widget"; callId: string; name: string; data: unknown }
  | { type: "turn"; outcome: "completed" | "failed" | "cancelled" }
  | { type: "error"; message: string }

/** Assistant content in arrival order: reasoning summaries, tool calls, widgets, and text. */
export type AssistantPart =
  | { type: "thought"; id?: string; thought: string }
  | { type: "tool"; callId: string }
  /** A widget tool's result, drawn by the customer's component registered under `name`. */
  | { type: "widget"; callId: string; name: string; data: unknown }
  | { type: "text"; id?: string; text: string }

/** A file attached to a user message, as the chat shows it. The file itself stays on the platform. */
export type Attachment = {
  name: string
  mediaType: string
}

/** A file as the browser sends it with a message. Never stored by Melony. */
export type AttachmentUpload = Attachment & {
  /** The file's bytes, base64-encoded. */
  data: string
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"]
/** Sent to the model as text. */
export const TEXT_ATTACHMENT_TYPES = ["text/plain", "text/csv", "text/markdown", "application/json"]

/**
 * The file types each platform takes in a user message. OpenAI agent sessions
 * accept text and images only; Claude Managed Agents also read PDFs.
 */
export const ATTACHMENT_TYPES: Record<Platform, readonly string[]> = {
  anthropic: [...IMAGE_TYPES, "application/pdf", ...TEXT_ATTACHMENT_TYPES],
  openai: [...IMAGE_TYPES, ...TEXT_ATTACHMENT_TYPES],
}

/** Default size cap for one attached file: 5 MB, the platforms' image limit. */
export const DEFAULT_ATTACHMENT_BYTES = 5 * 1024 * 1024

/** At most this many files per message. */
export const MAX_ATTACHMENTS = 5

export type Message = {
  id: string
  role: "user" | "assistant"
  content: string
  /** User messages only: the files sent with it. */
  attachments?: Attachment[]
  createdAt: string
  tools?: ToolCall[]
  parts?: AssistantPart[]
  /** Platform-supplied reasoning summary only; never hidden chain-of-thought. */
  thinking?: string
}

/** One of the signed-in user's chats, as listed in history. */
export type SessionSummary = {
  id: string
  title: string
  preview: string
  createdAt: string
  updatedAt: string
}

/** A custom tool as Claude Managed Agents declares it on the agent. */
export type AnthropicToolDefinition = {
  type: "custom"
  name: string
  description: string
  input_schema: Record<string, unknown>
}

/** A function tool as the OpenAI Agents API declares it on the agent. */
export type OpenAIToolDefinition = {
  type: "function"
  name: string
  description: string
  parameters: Record<string, unknown>
}

/** A custom tool's definition in the platform's JSON shape, to add to the agent. */
export type ToolDefinition = AnthropicToolDefinition | OpenAIToolDefinition

/** Response of `GET {endpoint}/starters`: messages an empty chat offers as buttons. */
export type StartersResponse = { starters: string[] }

/** Response of `GET {endpoint}/sessions`. */
export type ListSessionsResponse = { sessions: SessionSummary[] }

/** Response of `GET {endpoint}/sessions/:id`. */
export type ReadSessionResponse = { session: SessionSummary; messages: Message[] }

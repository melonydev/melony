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
  | { type: "turn"; outcome: "completed" | "failed" | "cancelled" }
  | { type: "error"; message: string }

/** Assistant content in arrival order: reasoning summaries, tool calls, and text. */
export type AssistantPart =
  | { type: "thought"; id?: string; thought: string }
  | { type: "tool"; callId: string }
  | { type: "text"; id?: string; text: string }

export type Message = {
  id: string
  role: "user" | "assistant"
  content: string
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

/** A custom tool's definition in the platform's JSON shape, to add to the agent. */
export type ToolDefinition = {
  type: "custom"
  name: string
  description: string
  input_schema: Record<string, unknown>
}

/** Response of `GET {endpoint}/sessions`. */
export type ListSessionsResponse = { sessions: SessionSummary[] }

/** Response of `GET {endpoint}/sessions/:id`. */
export type ReadSessionResponse = { session: SessionSummary; messages: Message[] }

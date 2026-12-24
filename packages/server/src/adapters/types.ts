import type { AttachmentUpload, Message, MelonyEvent, Platform, ToolDefinition } from "@melony/core"
import type { StoredAttachment } from "../attachments.js"
import type { ToolOutcome } from "../tool.js"

export type CustomToolCall = { id: string; name: string; input: unknown }

/**
 * One user message: text and the files sent with it, already checked by the server.
 * A stored file (`ref`) stays in the customer's storage; the agent gets a note instead.
 */
export type TurnInput = { text: string; attachments: (AttachmentUpload | StoredAttachment)[] }

export type TurnContext = {
  /**
   * Run one of the customer's custom tools in this process. Never throws.
   * (When approvals land, this is where a call can wait for a person.)
   */
  runTool: (call: CustomToolCall) => Promise<ToolOutcome>
  signal: AbortSignal
}

/** What a new session uses in place of the agent's own settings. Unset: the agent's. */
export type SessionSettings = {
  instructions?: string
  /** Every tool the session gets, in the platform's shape. Replaces the agent's whole list. */
  tools?: ToolDefinition[]
}

/** One hosted agent platform. Each adapter talks to exactly one. */
export interface PlatformAdapter {
  readonly platform: Platform
  createSession(settings?: SessionSettings): Promise<string>
  /** Send one user message and stream the turn until it ends. */
  runTurn(sessionId: string, input: TurnInput, context: TurnContext): AsyncGenerator<MelonyEvent>
  cancelTurn(sessionId: string): Promise<void>
  listMessages(sessionId: string): Promise<Message[]>
}

import type { Message, MelonyEvent, Platform } from "@melony/core"
import type { ToolOutcome } from "../tool.js"

export type CustomToolCall = { id: string; name: string; input: unknown }

export type TurnContext = {
  /**
   * Run one of the customer's custom tools in this process. Never throws.
   * (When approvals land, this is where a call can wait for a person.)
   */
  runTool: (call: CustomToolCall) => Promise<ToolOutcome>
  signal: AbortSignal
}

/** One hosted agent platform. Each adapter talks to exactly one. */
export interface PlatformAdapter {
  readonly platform: Platform
  createSession(): Promise<string>
  /** Send one user message and stream the turn until it ends. */
  runTurn(sessionId: string, input: string, context: TurnContext): AsyncGenerator<MelonyEvent>
  cancelTurn(sessionId: string): Promise<void>
  listMessages(sessionId: string): Promise<Message[]>
}

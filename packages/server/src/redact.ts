import type { Message, MelonyEvent } from "@melony/core"

/** What the browser may see besides replies. Both default to false. */
export type Expose = {
  /** Tool names, inputs and results. A tool's own `label` is always shown while it runs. */
  tools?: boolean
  /** Platform reasoning summaries. Whether the model is thinking right now is always shown. */
  reasoning?: boolean
}

/** An error whose message is written for end users and safe to show them. */
export class PlatformError extends Error {
  override name = "PlatformError"
}

export const GENERIC_ERROR = "The agent could not be reached."

export function visibleEvent(event: MelonyEvent, expose: Expose): MelonyEvent | null {
  if (event.type === "tool" && !expose.tools) return null
  if ((event.type === "reasoning.delta" || event.type === "reasoning.done") && !expose.reasoning) {
    return null
  }
  return event
}

export function visibleMessages(messages: Message[], expose: Expose): Message[] {
  return messages
    .map((message) => {
      const visible: Message = { ...message }
      if (!expose.tools) delete visible.tools
      if (!expose.reasoning) delete visible.thinking
      visible.parts = message.parts?.filter(
        (part) =>
          part.type === "text" ||
          part.type === "widget" ||
          (part.type === "tool" && expose.tools) ||
          (part.type === "thought" && expose.reasoning),
      )
      if (!visible.parts?.length) delete visible.parts
      return visible
    })
    .filter((message) => message.role === "user" || message.content.trim() || message.parts?.length)
}

/** Strip likely credential fragments before logging. */
export function redactCredentialShapes(text: string): string {
  return text
    .replace(/\{[\s\S]*?"private_key"\s*:[\s\S]*?\}/g, "[redacted credentials]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "sk-[redacted]")
}

export type Logger = (label: string, detail: string) => void

export const defaultLogger: Logger = (label, detail) => {
  console.error(`[melony] ${label}`, redactCredentialShapes(detail))
}

/** The message to show a user for any thrown error. Only PlatformError text passes through. */
export function clientSafeError(error: unknown): string {
  if (error instanceof PlatformError) return redactCredentialShapes(error.message)
  return GENERIC_ERROR
}

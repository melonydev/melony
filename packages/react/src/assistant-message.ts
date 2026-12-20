import type { AssistantPart, MelonyEvent, ToolCall } from "@melony/core"

const TERMINAL = new Set<ToolCall["status"]>(["completed", "failed"])

function mergeToolCall(current: ToolCall | undefined, incoming: ToolCall): ToolCall {
  if (!current) return incoming
  const error = incoming.error || current.error || incoming.error
  let status = incoming.status || current.status
  if (TERMINAL.has(current.status) && !TERMINAL.has(incoming.status)) status = current.status
  if (error) status = "failed"
  return {
    id: incoming.id || current.id,
    callId: incoming.callId || current.callId,
    name: incoming.name || current.name,
    arguments: incoming.arguments !== undefined ? incoming.arguments : current.arguments,
    output: incoming.output !== undefined ? incoming.output : current.output,
    error,
    status,
  }
}

/** Builds one streamed assistant reply from events, keeping parts in arrival order. */
export class AssistantMessageBuilder {
  private readonly parts: AssistantPart[] = []
  private readonly texts = new Map<string, Extract<AssistantPart, { type: "text" }>>()
  private readonly thoughts = new Map<string, Extract<AssistantPart, { type: "thought" }>>()
  private tools: ToolCall[] = []
  error?: string

  /** Returns true when the event changed the message. */
  apply(event: MelonyEvent): boolean {
    switch (event.type) {
      case "text.delta":
        if (!event.delta) return false
        this.text(event.itemId, event.delta, false)
        return true
      case "text.done":
        this.text(event.itemId, event.text, true)
        return true
      case "reasoning.delta":
        if (!event.delta) return false
        this.thought(event.itemId, event.delta, false)
        return true
      case "reasoning.done":
        this.thought(event.itemId, event.text, true)
        return true
      case "tool": {
        const index = this.tools.findIndex((tool) => tool.callId === event.tool.callId)
        if (index === -1) {
          this.tools = [...this.tools, event.tool]
          this.parts.push({ type: "tool", callId: event.tool.callId })
        } else {
          this.tools = this.tools.map((tool, i) => (i === index ? mergeToolCall(tool, event.tool) : tool))
        }
        return true
      }
      case "widget": {
        // Takes the place of its tool call, as it does in a reopened chat.
        const widget = { type: "widget" as const, callId: event.callId, name: event.name, data: event.data }
        const index = this.parts.findIndex((part) => part.type === "tool" && part.callId === event.callId)
        if (index === -1) this.parts.push(widget)
        else this.parts[index] = widget
        return true
      }
      case "error":
        this.error = event.message
        return true
      default:
        return false
    }
  }

  get hasContent() {
    return this.parts.length > 0 || Boolean(this.error)
  }

  snapshot() {
    const parts = this.parts.map((part) => ({ ...part }))
    const content = parts
      .filter((part): part is Extract<AssistantPart, { type: "text" }> => part.type === "text")
      .map((part) => part.text)
      .filter((text) => text.trim())
      .join("\n\n")
    return {
      content,
      parts: parts.length ? parts : undefined,
      tools: this.tools.length ? this.tools : undefined,
      error: this.error,
    }
  }

  private text(itemId: string, text: string, replace: boolean) {
    const id = itemId || "text"
    let part = this.texts.get(id)
    if (!part) {
      part = { type: "text", id, text: "" }
      this.texts.set(id, part)
      this.parts.push(part)
    }
    part.text = replace ? text : part.text + text
  }

  private thought(itemId: string, text: string, replace: boolean) {
    const id = itemId || "reasoning"
    let part = this.thoughts.get(id)
    if (!part) {
      part = { type: "thought", id, thought: "" }
      this.thoughts.set(id, part)
      this.parts.push(part)
    }
    part.thought = replace ? text : part.thought + text
  }
}

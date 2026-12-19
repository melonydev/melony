import type { MelonyEvent } from "@melony/core"
import { describe, expect, it } from "vitest"
import { mapAnthropicEvent } from "../src/adapters/anthropic.js"
import { mapOpenAIEvent } from "../src/adapters/openai.js"
import { visibleEvent } from "../src/redact.js"

type AnthropicEvent = Parameters<typeof mapAnthropicEvent>[0]
const anthropic = (events: Record<string, unknown>[]) => {
  const state = { interrupted: false, thinking: false }
  return events.flatMap((event) => mapAnthropicEvent(event as unknown as AnthropicEvent, state))
}
const now = new Date().toISOString()

describe("thinking state", () => {
  it("Anthropic: a thinking preview starts it and the agent.thinking event ends it", () => {
    expect(
      anthropic([
        { type: "event_start", event: { type: "agent.thinking", id: "th_1" } },
        { type: "agent.thinking", id: "th_1", processed_at: now },
        { type: "span.model_request_end", id: "sp_1", processed_at: now },
      ]),
    ).toEqual([
      { type: "thinking", active: true },
      { type: "thinking", active: false },
    ])
  })

  it("Anthropic: a request that ends mid-thought ends it; message previews don't start it", () => {
    expect(
      anthropic([
        { type: "event_start", event: { type: "agent.message", id: "msg_1" } },
        { type: "span.model_request_end", id: "sp_0", processed_at: now },
        { type: "event_start", event: { type: "agent.thinking", id: "th_1" } },
        { type: "span.model_request_end", id: "sp_1", processed_at: now },
      ]),
    ).toEqual([
      { type: "thinking", active: true },
      { type: "thinking", active: false },
    ])
  })

  it("OpenAI: a reasoning item starts it when added and ends it when done, with no summary text", () => {
    const item = { type: "reasoning", id: "rs_1", summary: [] }
    expect([
      ...mapOpenAIEvent({ type: "agent.session.turn.item.added", item }),
      ...mapOpenAIEvent({ type: "agent.session.turn.item.done", item }),
    ]).toEqual([
      { type: "thinking", active: true },
      { type: "thinking", active: false },
    ])
  })

  it("reaches the browser even when reasoning is hidden", () => {
    const thinking: MelonyEvent = { type: "thinking", active: true }
    expect(visibleEvent(thinking, {})).toEqual(thinking)
    expect(visibleEvent({ type: "reasoning.done", itemId: "r1", text: "secret" }, {})).toBeNull()
  })
})

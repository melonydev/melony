import type { MelonyEvent } from "@melony/core"
import { describe, expect, it } from "vitest"
import { z } from "zod"
import type { PlatformAdapter } from "../src/adapters/types.js"
import { createMelony, defineTool } from "../src/index.js"

/** An agent that calls one tool, says nothing while it runs, then replies. */
function quietAdapter(toolName: string): PlatformAdapter {
  return {
    platform: "anthropic",
    createSession: async () => "sesn_1",
    async *runTurn(_sessionId, _input, context): AsyncGenerator<MelonyEvent> {
      yield { type: "status", status: "in_progress" }
      await context.runTool({ id: "call_1", name: toolName, input: {} })
      yield { type: "text.done", itemId: "m1", text: "You have two orders." }
      yield { type: "turn", outcome: "completed" }
    },
    cancelTurn: async () => {},
    listMessages: async () => [],
  }
}

function setup(label: string | undefined) {
  let release!: () => void
  const finished = new Promise<void>((resolve) => {
    release = resolve
  })
  const orders = defineTool({
    name: "crm_orders_v2",
    description: "The user's orders.",
    label,
    input: z.object({}),
    run: async () => {
      await finished
      return { orders: 2, internalNote: "staff only" }
    },
  })
  const handler = createMelony({
    platform: "anthropic",
    agentId: "agent",
    apiKey: "sk-test",
    environmentId: "env",
    auth: () => ({ id: "user_1" }),
    tools: [orders],
    adapter: quietAdapter("crm_orders_v2"),
    log: () => {},
  }).handler()
  const send = () =>
    handler(
      new Request("https://app.example.com/api/assistant/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "my orders?" }),
      }),
    )
  return { send, release }
}

/** Read SSE events one at a time, so a test can look before the turn ends. */
function events(response: Response) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  return async function next(): Promise<MelonyEvent | null> {
    while (true) {
      const end = buffer.indexOf("\n\n")
      if (end !== -1) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (block.startsWith("data: ")) return JSON.parse(block.slice(6)) as MelonyEvent
        continue
      }
      const { value, done } = await reader.read()
      if (done) return null
      buffer += value
    }
  }
}

async function rest(next: () => Promise<MelonyEvent | null>) {
  const all: MelonyEvent[] = []
  for (let event = await next(); event; event = await next()) all.push(event)
  return all
}

describe("tool labels", () => {
  it("shows a running tool's label while the platform is quiet, then clears it", async () => {
    const { send, release } = setup("Checking your orders")
    const next = events(await send())

    expect(await next()).toMatchObject({ type: "session" })
    expect(await next()).toEqual({ type: "status", status: "in_progress" })
    // The tool is still running: the label arrives before any platform event.
    expect(await next()).toEqual({ type: "activity", callId: "call_1", label: "Checking your orders" })

    release()
    const after = await rest(next)
    expect(after[0]).toEqual({ type: "activity", callId: "call_1", label: null })
    expect(after.map((event) => event.type)).toEqual(["activity", "text.done", "turn"])
    expect(JSON.stringify(after)).not.toMatch(/crm_orders_v2|staff only/)
  })

  it("sends nothing about a tool without a label", async () => {
    const { send, release } = setup(undefined)
    release()
    const all = await rest(events(await send()))
    expect(all.map((event) => event.type)).toEqual(["session", "status", "text.done", "turn"])
    expect(JSON.stringify(all)).not.toMatch(/crm_orders_v2|staff only/)
  })

  it("refuses an empty label", () => {
    expect(() =>
      defineTool({ name: "x", description: "x", label: " ", input: z.object({}), run: () => "" }),
    ).toThrow(/empty label/)
  })
})

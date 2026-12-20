import type { Message, MelonyEvent } from "@melony/core"
import { describe, expect, it } from "vitest"
import { z } from "zod"
import type { PlatformAdapter } from "../src/adapters/types.js"
import { createMelony, defineTool, visitors } from "../src/index.js"

const history: Message[] = [
  {
    id: "m1",
    role: "assistant",
    content: "Here it is.",
    createdAt: "2026-12-20T00:00:00.000Z",
    tools: [
      { id: "t1", callId: "call_1", name: "show_order", output: '{"id":"A1","total":12}', status: "completed" },
      { id: "t2", callId: "call_2", name: "crm_lookup", output: "staff only", status: "completed" },
      { id: "t3", callId: "call_3", name: "show_order", error: "boom", status: "failed" },
    ],
    parts: [
      { type: "tool", callId: "call_1" },
      { type: "tool", callId: "call_2" },
      { type: "tool", callId: "call_3" },
      { type: "text", id: "x", text: "Here it is." },
    ],
  },
]

/** An agent that calls the named tool, then replies; its history is fixed. */
function adapter(toolName: string): PlatformAdapter {
  return {
    platform: "anthropic",
    createSession: async () => "sesn_1",
    async *runTurn(_sessionId, _input, context): AsyncGenerator<MelonyEvent> {
      yield { type: "status", status: "in_progress" }
      await context.runTool({ id: "call_1", name: toolName, input: { id: "A1" } })
      yield { type: "text.done", itemId: "m1", text: "Here it is." }
      yield { type: "turn", outcome: "completed" }
    },
    cancelTurn: async () => {},
    listMessages: async () => history,
  }
}

const showOrder = defineTool({
  name: "show_order",
  description: "Shows one order as a card.",
  widget: "order",
  input: z.object({ id: z.string() }),
  run: ({ id }) => ({ id, total: 12 }),
})
const crmLookup = defineTool({
  name: "crm_lookup",
  description: "Internal lookup.",
  input: z.object({}),
  run: () => "staff only",
})

function setup(toolName = "show_order") {
  return createMelony({
    platform: "anthropic",
    agentId: "agent",
    apiKey: "sk-test",
    environmentId: "env",
    auth: () => ({ id: "user_1" }),
    tools: [showOrder, crmLookup],
    adapter: adapter(toolName),
    log: () => {},
  }).handler()
}

async function events(response: Response) {
  const text = await response.text()
  return text
    .split("\n\n")
    .filter((block) => block.startsWith("data: "))
    .map((block) => JSON.parse(block.slice(6)) as MelonyEvent)
}

const post = () =>
  new Request("https://app.example.com/api/assistant/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "show my order" }),
  })

describe("widgets", () => {
  it("sends a widget tool's result once it succeeds", async () => {
    const all = await events(await setup()(post()))
    expect(all).toContainEqual({ type: "widget", callId: "call_1", name: "order", data: { id: "A1", total: 12 } })
    expect(all.map((event) => event.type)).toEqual(["session", "status", "widget", "text.done", "turn"])
    expect(JSON.stringify(all)).not.toMatch(/show_order/)
  })

  it("sends nothing for a tool without a widget", async () => {
    const all = await events(await setup("crm_lookup")(post()))
    expect(all.map((event) => event.type)).toEqual(["session", "status", "text.done", "turn"])
    expect(JSON.stringify(all)).not.toMatch(/staff only/)
  })

  it("draws widgets again in a reopened chat, and only those", async () => {
    const handler = setup()
    await (await handler(post())).text()
    const response = await handler(new Request("https://app.example.com/api/assistant/sessions/sesn_1"))
    const body = (await response.json()) as { messages: Message[] }
    expect(body.messages[0]!.parts).toEqual([
      { type: "widget", callId: "call_1", name: "order", data: { id: "A1", total: 12 } },
      { type: "text", id: "x", text: "Here it is." },
    ])
    expect(body.messages[0]!.tools).toBeUndefined()
    expect(JSON.stringify(body)).not.toMatch(/staff only|boom|show_order/)
  })

  it("reaches visitors too", async () => {
    const handler = createMelony({
      platform: "anthropic",
      agentId: "agent",
      apiKey: "sk-test",
      environmentId: "env",
      auth: visitors({ secret: "s".repeat(32), origins: ["https://shop.example.com"] }),
      tools: [showOrder],
      adapter: adapter("show_order"),
      log: () => {},
    }).handler()
    const token = await (
      await handler(
        new Request("https://chat.example.com/api/assistant/token", {
          method: "POST",
          headers: { origin: "https://shop.example.com" },
        }),
      )
    ).json()
    const response = await handler(
      new Request("https://chat.example.com/api/assistant/sessions", {
        method: "POST",
        headers: {
          origin: "https://shop.example.com",
          "content-type": "application/json",
          authorization: `Bearer ${(token as { token: string }).token}`,
        },
        body: JSON.stringify({ message: "show my order" }),
      }),
    )
    expect(await events(response)).toContainEqual(expect.objectContaining({ type: "widget", name: "order" }))
  })

  it("refuses an empty widget name", () => {
    expect(() =>
      defineTool({ name: "x", description: "x", widget: " ", input: z.object({}), run: () => "" }),
    ).toThrow(/empty widget/)
  })
})

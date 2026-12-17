import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { createAnthropicAdapter } from "../src/adapters/anthropic.js"
import { createMelony, defineTool } from "../src/index.js"
import { agentMessage, fakeAnthropic, idle, readSse } from "./fake-anthropic.js"

const alice = { id: "user_alice", name: "Alice" }

function setup(
  onToolUse: (permission: string | undefined) => Record<string, unknown>,
  options: { expose?: { tools?: boolean } } = {},
) {
  const run = vi.fn(async (input: { orderId: string }, { user }: { user: { id: string } }) => ({
    orderId: input.orderId,
    owner: user.id,
    status: "shipped",
  }))
  const lookupOrder = defineTool({
    name: "lookup_order",
    description: "Look up one of the signed-in user's orders.",
    input: z.object({ orderId: z.string().min(1) }),
    run,
  })

  const fake = fakeAnthropic((sent, push) => {
    if (sent.type === "user.message") {
      push({ type: "session.status_running", id: "run_1" })
      push({ type: "agent.custom_tool_use", id: "tool_1", name: "lookup_order", ...onToolUse("allow") })
      push(idle({ type: "requires_action", event_ids: ["tool_1"] }))
    }
    if (sent.type === "user.custom_tool_result" || sent.type === "user.tool_confirmation") {
      if (sent.type === "user.custom_tool_result") push({ ...sent, id: "result_1" })
      push(agentMessage("msg_1", "Your order has shipped."))
      push(idle({ type: "end_turn" }))
    }
  })

  const melony = createMelony({
    platform: "anthropic",
    agentId: "agent_1",
    apiKey: "sk-test",
    environmentId: "env_1",
    auth: () => alice,
    tools: [lookupOrder],
    expose: options.expose,
    adapter: createAnthropicAdapter({
      agentId: "agent_1",
      apiKey: "sk-test",
      environmentId: "env_1",
      client: fake.client,
      log: () => {},
    }),
    log: () => {},
  })

  const chat = (message: string) =>
    melony.handler()(
      new Request("http://localhost/api/assistant/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message }),
      }),
    )

  return { fake, run, chat, melony }
}

describe("custom tool loop", () => {
  it("runs an allowed tool in-process with the signed-in user and continues the turn", async () => {
    const { fake, run, chat } = setup(() => ({ input: { orderId: "A-1" }, evaluated_permission: "allow" }))

    const events = await readSse(await chat("Where is order A-1?"))

    expect(run).toHaveBeenCalledOnce()
    expect(run.mock.calls[0]![0]).toEqual({ orderId: "A-1" })
    expect(run.mock.calls[0]![1].user).toEqual(alice)

    const result = fake.sent.find((event) => event.type === "user.custom_tool_result")
    expect(result).toMatchObject({ custom_tool_use_id: "tool_1", is_error: false })
    expect(JSON.parse((result!.content as { text: string }[])[0]!.text)).toEqual({
      orderId: "A-1",
      owner: "user_alice",
      status: "shipped",
    })

    expect(events.map((event) => event.type)).toEqual([
      "session",
      "status",
      "text.done",
      "status",
      "turn",
    ])
    expect(events.at(-1)).toMatchObject({ type: "turn", outcome: "completed" })
  })

  it("does not send tool calls or results to the browser by default", async () => {
    const { chat } = setup(() => ({ input: { orderId: "A-1" }, evaluated_permission: "allow" }))
    const events = await readSse(await chat("Where is order A-1?"))
    expect(events.some((event) => event.type === "tool")).toBe(false)
    expect(JSON.stringify(events)).not.toContain("shipped\"")
  })

  it("sends tool events when tools are exposed", async () => {
    const { chat } = setup(() => ({ input: { orderId: "A-1" }, evaluated_permission: "allow" }), {
      expose: { tools: true },
    })
    const events = await readSse(await chat("Where is order A-1?"))
    expect(events.filter((event) => event.type === "tool")).toHaveLength(2)
  })

  it("returns an error result without running the tool when input is invalid", async () => {
    const { fake, run, chat } = setup(() => ({ input: { orderId: 42 }, evaluated_permission: "allow" }))
    await readSse(await chat("Where is my order?"))
    expect(run).not.toHaveBeenCalled()
    const result = fake.sent.find((event) => event.type === "user.custom_tool_result")
    expect(result).toMatchObject({ is_error: true })
    expect((result!.content as { text: string }[])[0]!.text).toContain("Invalid input for lookup_order")
  })

  it("returns an error result for a tool this server does not define", async () => {
    const { fake, run, chat } = setup(() => ({
      name: "delete_everything",
      input: {},
      evaluated_permission: "allow",
    }))
    await readSse(await chat("Delete it all"))
    expect(run).not.toHaveBeenCalled()
    const result = fake.sent.find((event) => event.type === "user.custom_tool_result")
    expect(result).toMatchObject({ is_error: true })
    expect((result!.content as { text: string }[])[0]!.text).toContain('Unknown tool "delete_everything"')
  })

  it("denies calls that wait for approval instead of running them", async () => {
    const { fake, run, chat } = setup(() => ({ input: { orderId: "A-1" }, evaluated_permission: "ask" }))
    await readSse(await chat("Where is order A-1?"))
    expect(run).not.toHaveBeenCalled()
    expect(fake.sent).toContainEqual(
      expect.objectContaining({ type: "user.tool_confirmation", tool_use_id: "tool_1", result: "deny" }),
    )
  })

  it("runs a call without a permission decision only once an idle lists it", async () => {
    const { run, chat } = setup(() => ({ input: { orderId: "A-1" } }))
    const events = await readSse(await chat("Where is order A-1?"))
    expect(run).toHaveBeenCalledOnce()
    expect(events.at(-1)).toMatchObject({ type: "turn", outcome: "completed" })
  })

  it("prints tool definitions in the platform's JSON shape", () => {
    const { melony } = setup(() => ({}))
    expect(melony.toolDefinitions()).toEqual([
      {
        type: "custom",
        name: "lookup_order",
        description: "Look up one of the signed-in user's orders.",
        input_schema: {
          type: "object",
          properties: { orderId: { type: "string", minLength: 1 } },
          required: ["orderId"],
        },
      },
    ])
  })
})

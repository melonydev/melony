import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { createOpenAIAdapter } from "../src/adapters/openai.js"
import { createMelony, defineTool } from "../src/index.js"
import { readSse } from "./fake-anthropic.js"
import { assistantText, fakeOpenAI, itemDone, requiresAction, turnCompleted } from "./fake-openai.js"

const alice = { id: "user_alice" }

function setup(
  action: Record<string, unknown>,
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

  const fake = fakeOpenAI((sent, push) => {
    if (sent.type === "agent.session.input.message") {
      push({ type: "agent.session.turn.in_progress" })
      if (action.type === "function_call") {
        push(
          itemDone({
            type: "function_call",
            id: "fc_1",
            call_id: action.call_id,
            name: action.name,
            arguments: action.arguments,
            status: "completed",
            turn_id: "turn_1",
          }),
        )
      }
      push(requiresAction([action]))
    }
    if (sent.type === "agent.session.input.tool_result") {
      push(
        itemDone({
          type: "function_call_output",
          id: "fco_1",
          call_id: sent.call_id,
          output: sent.output ?? null,
          error: sent.error ?? null,
        }),
      )
    }
    if (sent.type !== "agent.session.input.message") {
      for (const event of assistantText("msg_1", "Your order has shipped.")) push(event)
      push(turnCompleted)
    }
  })

  const melony = createMelony({
    platform: "openai",
    agentId: "agent_1",
    apiKey: "sk-test",
    user: () => alice,
    tools: [lookupOrder],
    expose: options.expose,
    adapter: createOpenAIAdapter({ agentId: "agent_1", apiKey: "sk-test", client: fake.client, log: () => {} }),
    log: () => {},
  })
  const handler = melony.handler()

  const chat = (message: string) =>
    handler(
      new Request("http://localhost/api/assistant/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message }),
      }),
    )

  return { fake, run, chat, melony, handler }
}

const functionCall = (args: unknown, name = "lookup_order") => ({
  type: "function_call",
  call_id: "call_1",
  name,
  arguments: args,
  turn_id: "turn_1",
})

describe("OpenAI adapter: function tool loop", () => {
  it("runs a function call in-process with the signed-in user and continues the turn", async () => {
    const { fake, run, chat } = setup(functionCall(JSON.stringify({ orderId: "A-1" })))

    const events = await readSse(await chat("Where is order A-1?"))

    expect(run).toHaveBeenCalledOnce()
    expect(run.mock.calls[0]![0]).toEqual({ orderId: "A-1" })
    expect(run.mock.calls[0]![1].user).toEqual(alice)

    const result = fake.sent.find((event) => event.type === "agent.session.input.tool_result")
    expect(result).toMatchObject({ call_id: "call_1", turn_id: "turn_1", success: true })
    expect(JSON.parse(result!.output as string)).toEqual({ orderId: "A-1", owner: "user_alice", status: "shipped" })

    expect(events.map((event) => event.type)).toEqual(["session", "status", "text.done", "status", "turn"])
    expect(events.at(-1)).toMatchObject({ type: "turn", outcome: "completed" })
  })

  it("accepts arguments already parsed as an object", async () => {
    const { run, chat } = setup(functionCall({ orderId: "A-2" }))
    await readSse(await chat("Where is order A-2?"))
    expect(run.mock.calls[0]![0]).toEqual({ orderId: "A-2" })
  })

  it("does not send tool calls or results to the browser by default", async () => {
    const { chat } = setup(functionCall(JSON.stringify({ orderId: "A-1" })))
    const events = await readSse(await chat("Where is order A-1?"))
    expect(events.some((event) => event.type === "tool")).toBe(false)
    expect(JSON.stringify(events)).not.toContain("user_alice")
  })

  it("sends tool events when tools are exposed", async () => {
    const { chat } = setup(functionCall(JSON.stringify({ orderId: "A-1" })), { expose: { tools: true } })
    const events = await readSse(await chat("Where is order A-1?"))
    const tools = events.filter((event) => event.type === "tool")
    expect(tools).toHaveLength(2)
    expect(tools[0]).toMatchObject({ tool: { name: "lookup_order", arguments: { orderId: "A-1" } } })
  })

  it("returns a failed result without running the tool when input is invalid", async () => {
    const { fake, run, chat } = setup(functionCall(JSON.stringify({ orderId: 42 })))
    await readSse(await chat("Where is my order?"))
    expect(run).not.toHaveBeenCalled()
    const result = fake.sent.find((event) => event.type === "agent.session.input.tool_result")
    expect(result).toMatchObject({ success: false })
    expect(result!.error).toContain("Invalid input for lookup_order")
  })

  it("returns a failed result for a function this server does not define", async () => {
    const { fake, run, chat } = setup(functionCall("{}", "delete_everything"))
    await readSse(await chat("Delete it all"))
    expect(run).not.toHaveBeenCalled()
    const result = fake.sent.find((event) => event.type === "agent.session.input.tool_result")
    expect(result).toMatchObject({ success: false })
    expect(result!.error).toContain('Unknown tool "delete_everything"')
  })

  it("denies MCP calls that wait for approval", async () => {
    const { fake, run, chat } = setup({
      type: "mcp_approval_request",
      request_id: "req_1",
      turn_id: "turn_1",
      request: { type: "mcp_tool_call", name: "send_email", server_label: "mail", arguments: {}, message: "" },
    })
    const events = await readSse(await chat("Email my boss"))
    expect(run).not.toHaveBeenCalled()
    expect(fake.sent).toContainEqual({
      type: "agent.session.input.mcp_approval_request_result",
      request_id: "req_1",
      response: { type: "mcp_tool_call", decision: "deny" },
    })
    expect(events.at(-1)).toMatchObject({ type: "turn", outcome: "completed" })
  })

  it("strips tool calls when reading a session back", async () => {
    const { chat, handler } = setup(functionCall(JSON.stringify({ orderId: "A-1" })))
    const events = await readSse(await chat("Where is order A-1?"))
    const sessionId = events.find((event) => event.type === "session")!.sessionId as string

    const read = (await (await handler(new Request(`http://localhost/api/assistant/sessions/${sessionId}`))).json()) as {
      messages: { role: string; content: string; tools?: unknown; parts?: { type: string }[] }[]
    }
    expect(read.messages.map((message) => [message.role, message.content])).toEqual([
      ["user", "Where is order A-1?"],
      ["assistant", "Your order has shipped."],
    ])
    expect(read.messages[1]!.tools).toBeUndefined()
    expect(read.messages[1]!.parts).toEqual([{ type: "text", id: "msg_1", text: "Your order has shipped." }])
  })

  it("prints function tool definitions for OpenAI", () => {
    const { melony } = setup(functionCall("{}"))
    expect(melony.toolDefinitions()).toEqual([
      {
        type: "function",
        name: "lookup_order",
        description: "Look up one of the signed-in user's orders.",
        parameters: {
          type: "object",
          properties: { orderId: { type: "string", minLength: 1 } },
          required: ["orderId"],
        },
      },
    ])
  })

  it("refuses a vault without the hosted environment", () => {
    expect(() => createOpenAIAdapter({ agentId: "a", apiKey: "k", vaultId: "vault_1" })).toThrow(/hosted/)
  })
})

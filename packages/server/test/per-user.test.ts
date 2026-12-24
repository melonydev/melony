import type { User } from "@melony/core"
import type OpenAI from "openai"
import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { createAnthropicAdapter } from "../src/adapters/anthropic.js"
import { createOpenAIAdapter } from "../src/adapters/openai.js"
import { createMelony, defineTool, type MelonyOptions } from "../src/index.js"
import { agentMessage, fakeAnthropic, idle, readSse } from "./fake-anthropic.js"

type Person = User & { role: string }
const tool = (name: string) => {
  const run = vi.fn(async () => "done")
  return Object.assign(defineTool({ name, description: name, input: z.object({}), run }), { run })
}

function setup(options: Partial<MelonyOptions<Person>>, call = "staff_tool") {
  const fake = fakeAnthropic((sent, push) => {
    if (sent.type === "user.message") {
      push({ type: "agent.custom_tool_use", id: `t_${Math.random()}`, name: call, input: {}, evaluated_permission: "allow" })
    }
    if (sent.type === "user.custom_tool_result") {
      push(agentMessage("m", "ok"))
      push(idle({ type: "end_turn" }))
    }
  })
  const user: Person = { id: "u1", role: "staff" }
  const log = vi.fn()
  const agent = { agentId: "agent_1", apiKey: "sk-test", environmentId: "env_1" }
  const melony = createMelony<Person>({
    platform: "anthropic",
    ...agent,
    auth: () => ({ ...user }),
    adapter: createAnthropicAdapter({ ...agent, client: fake.client, log }),
    log,
    ...options,
  })
  const send = async (path = "/sessions") =>
    readSse(
      await melony.handler()(
        new Request(`http://localhost/api/assistant${path}`, { method: "POST", body: JSON.stringify({ message: "hi", role: "staff" }) }),
      ),
    )
  return { fake, user, log, melony, send }
}

describe("instructions and tools per user", () => {
  it("sends only the agent ID when neither depends on the user", async () => {
    const { fake, send } = setup({ tools: [tool("staff_tool")] })
    await send()
    expect(fake.created[0]!.agent).toBe("agent_1")
  })

  it("starts each chat with that user's instructions and tools only", async () => {
    const { fake, user, send, melony } = setup({
      instructions: async (who) => `For ${who.role}`,
      tools: (who) => [tool(`${who.role}_tool`)],
    })
    await send()
    user.role = "customer"
    await send()
    expect(fake.created.map((params) => params.agent)).toEqual(
      ["staff", "customer"].map((role) => ({
        type: "agent_with_overrides",
        id: "agent_1",
        system: `For ${role}`,
        tools: [{ type: "custom", name: `${role}_tool`, description: `${role}_tool`, input_schema: { type: "object", properties: {} } }],
      })),
    )
    expect(melony.toolDefinitions()).toEqual([])
  })

  it("keeps the agent's tools when only instructions are set, and clears them for an empty list", async () => {
    const only = setup({ instructions: () => "Hello", tools: [tool("staff_tool")] })
    await only.send()
    expect(only.fake.created[0]!.agent).toEqual({ type: "agent_with_overrides", id: "agent_1", system: "Hello" })
    const none = setup({ tools: () => [] })
    await none.send()
    expect(none.fake.created[0]!.agent).toEqual({ type: "agent_with_overrides", id: "agent_1", tools: [] })
  })

  it("does not run a tool the user has lost, even in an old chat", async () => {
    const staffTool = tool("staff_tool")
    const { fake, user, send } = setup({ tools: (who) => (who.role === "staff" ? [staffTool] : []) })
    const [first] = await send()
    expect(staffTool.run).toHaveBeenCalledOnce()
    user.role = "customer"
    await send(`/sessions/${first!.sessionId as string}/messages`)
    expect(staffTool.run).toHaveBeenCalledOnce()
    expect(fake.created).toHaveLength(1)
    expect(fake.sent.filter((event) => event.type === "user.custom_tool_result").at(-1)).toMatchObject({ is_error: true })
  })

  it("never falls back to the agent's own when something goes wrong", async () => {
    const fail = () => {
      throw new Error("secret detail")
    }
    for (const options of [{ instructions: fail }, { tools: fail }, { instructions: () => " " }, { tools: () => [tool("a"), tool("a")] }]) {
      const { fake, log, send } = setup(options)
      const events = await send()
      expect(events).toEqual([{ type: "error", message: "The agent could not be reached." }])
      expect(fake.created).toHaveLength(0)
      expect(log).toHaveBeenCalledWith("Turn failed", expect.any(String))
    }
  })

  it("passes them to OpenAI in its own shape", async () => {
    const create = vi.fn(async (_params: unknown) => ({ id: "s1" }))
    const client = { beta: { agents: { sessions: { create, events: {} } } } } as unknown as OpenAI
    const adapter = createOpenAIAdapter({ agentId: "agent_1", apiKey: "sk-test", client })
    await adapter.createSession()
    expect(create.mock.calls[0]![0]).not.toHaveProperty("agent")
    await adapter.createSession({ instructions: "Hello", tools: [] })
    expect(create.mock.calls[1]![0]).toMatchObject({ agent_id: "agent_1", agent: { instructions: "Hello", tools: [] } })
  })
})

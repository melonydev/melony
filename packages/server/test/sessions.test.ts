import { describe, expect, it } from "vitest"
import { createAnthropicAdapter } from "../src/adapters/anthropic.js"
import { createMelony } from "../src/index.js"
import { agentMessage, fakeAnthropic, idle, readSse } from "./fake-anthropic.js"

function setup() {
  const fake = fakeAnthropic((sent, push) => {
    if (sent.type === "user.message") {
      push({
        type: "agent.tool_use",
        id: "bash_1",
        name: "bash",
        input: { command: "ls" },
        evaluated_permission: "allow",
        processed_at: new Date().toISOString(),
      })
      push(agentMessage(`msg_${Math.random()}`, "Hello."))
      push(idle({ type: "end_turn" }))
    }
  })

  const melony = createMelony({
    platform: "anthropic",
    agentId: "agent_1",
    apiKey: "sk-test",
    environmentId: "env_1",
    // The customer's own auth: here, a header.
    auth: (request) => {
      const id = request.headers.get("x-user")
      return id ? { id } : null
    },
    adapter: createAnthropicAdapter({
      agentId: "agent_1",
      apiKey: "sk-test",
      environmentId: "env_1",
      client: fake.client,
      log: () => {},
    }),
    log: () => {},
  })
  const handler = melony.handler()

  const call = (user: string | null, method: string, path: string, body?: unknown) =>
    handler(
      new Request(`http://localhost/api/assistant${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(user ? { "x-user": user } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    )

  const startChat = async (user: string, message: string) => {
    const events = await readSse(await call(user, "POST", "/sessions", { message }))
    const session = events.find((event) => event.type === "session")
    return session!.sessionId as string
  }

  return { call, startChat }
}

describe("session scoping", () => {
  it("answers 401 when the customer's auth has no user", async () => {
    const { call } = setup()
    expect((await call(null, "GET", "/sessions")).status).toBe(401)
    expect((await call(null, "POST", "/sessions", { message: "hi" })).status).toBe(401)
  })

  it("lists only the signed-in user's sessions", async () => {
    const { call, startChat } = setup()
    const aliceSession = await startChat("alice", "Alice's question")
    await startChat("bob", "Bob's question")

    const alice = (await (await call("alice", "GET", "/sessions")).json()) as {
      sessions: { id: string; title: string; preview: string }[]
    }
    expect(alice.sessions).toHaveLength(1)
    expect(alice.sessions[0]).toMatchObject({ id: aliceSession, title: "Alice's question", preview: "Hello." })
    expect(alice.sessions[0]).not.toHaveProperty("userId")

    const carol = (await (await call("carol", "GET", "/sessions")).json()) as { sessions: unknown[] }
    expect(carol.sessions).toEqual([])
  })

  it("hides another user's session behind a 404 on every route", async () => {
    const { call, startChat } = setup()
    const aliceSession = await startChat("alice", "Private question")

    expect((await call("bob", "GET", `/sessions/${aliceSession}`)).status).toBe(404)
    expect((await call("bob", "POST", `/sessions/${aliceSession}/messages`, { message: "hi" })).status).toBe(404)
    expect((await call("bob", "POST", `/sessions/${aliceSession}/cancel`)).status).toBe(404)
    expect((await call("bob", "GET", "/sessions/sesn_unknown")).status).toBe(404)
  })

  it("lets the owner continue and read a session, with tool calls stripped", async () => {
    const { call, startChat } = setup()
    const sessionId = await startChat("alice", "First")

    const next = await readSse(await call("alice", "POST", `/sessions/${sessionId}/messages`, { message: "Second" }))
    expect(next.at(-1)).toMatchObject({ type: "turn", outcome: "completed" })
    expect(next.some((event) => event.type === "session")).toBe(false)

    const read = (await (await call("alice", "GET", `/sessions/${sessionId}`)).json()) as {
      messages: { role: string; content: string; tools?: unknown; parts?: { type: string }[] }[]
    }
    expect(read.messages.map((message) => [message.role, message.content])).toEqual([
      ["user", "First"],
      ["assistant", "Hello."],
      ["user", "Second"],
      ["assistant", "Hello."],
    ])
    for (const message of read.messages) {
      expect(message.tools).toBeUndefined()
      expect(message.parts?.every((part) => part.type === "text") ?? true).toBe(true)
    }
  })

  it("rejects an empty message", async () => {
    const { call } = setup()
    expect((await call("alice", "POST", "/sessions", { message: "  " })).status).toBe(400)
  })
})

describe("auth", () => {
  const agent = { platform: "anthropic" as const, agentId: "agent_1", apiKey: "sk-test", environmentId: "env_1", log: () => {} }

  it("is required", () => {
    expect(() => createMelony({ ...agent } as never)).toThrow(/auth is required/)
  })

  it("answers 401 when the customer's auth throws, and never runs a turn", async () => {
    const handler = createMelony({
      ...agent,
      auth: () => {
        throw new Error("bad token")
      },
    }).handler()
    const response = await handler(new Request("http://localhost/api/assistant/sessions"))
    expect(response.status).toBe(401)
  })

  it("lets a provider wrap every request", async () => {
    const handler = createMelony({
      ...agent,
      auth: {
        user: () => null,
        handle: async (request, next) => {
          const response = await next(request)
          return new Response(response.body, { status: response.status, headers: { "x-wrapped": "yes" } })
        },
      },
    }).handler()
    const response = await handler(new Request("http://localhost/api/assistant/sessions"))
    expect(response.status).toBe(401)
    expect(response.headers.get("x-wrapped")).toBe("yes")
  })
})

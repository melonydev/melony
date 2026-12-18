import type { Message, MelonyEvent } from "@melony/core"
import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import type { PlatformAdapter } from "../src/adapters/types.js"
import { createMelony, defineTool, visitors, type Visitor, type VisitorOptions } from "../src/index.js"
import { readSse } from "./fake-anthropic.js"

const SITE = "https://shop.example.com"
const OTHER_SITE = "https://blog.example.com"
const EVIL = "https://evil.example.net"
const SECRET = "s".repeat(40)

/** An agent that calls a tool, thinks out loud, and replies. Everything a visitor must not see is in here. */
function fakeAdapter() {
  let count = 0
  const transcripts = new Map<string, Message[]>()
  const adapter: PlatformAdapter = {
    platform: "anthropic",
    createSession: async () => `sesn_${++count}`,
    async *runTurn(sessionId, input, context): AsyncGenerator<MelonyEvent> {
      yield { type: "status", status: "in_progress" }
      yield { type: "reasoning.done", itemId: "r1", text: "The visitor wants their order. Secret plan." }
      const outcome = await context.runTool({ id: "call_1", name: "store_hours", input: { day: "monday" } })
      yield {
        type: "tool",
        tool: { id: "t1", callId: "call_1", name: "store_hours", arguments: { day: "monday" }, output: outcome.output, status: "completed" },
      }
      yield { type: "text.done", itemId: "m1", text: `Open 9 to 5. (${input.text})` }
      yield { type: "turn", outcome: "completed" }
      transcripts.set(sessionId, [
        ...(transcripts.get(sessionId) ?? []),
        { id: `u${count}`, role: "user", content: input.text, createdAt: "" },
        {
          id: `a${count}`,
          role: "assistant",
          content: "Open 9 to 5.",
          createdAt: "",
          thinking: "Secret plan.",
          tools: [{ id: "t1", callId: "call_1", name: "store_hours", output: outcome.output, status: "completed" }],
          parts: [
            { type: "thought", thought: "Secret plan." },
            { type: "tool", callId: "call_1" },
            { type: "text", text: "Open 9 to 5." },
          ],
        },
      ])
    },
    cancelTurn: async () => {},
    listMessages: async (sessionId) => transcripts.get(sessionId) ?? [],
  }
  return adapter
}

function setup({ adapter: customAdapter, expose, ...overrides }: Partial<VisitorOptions> & { adapter?: PlatformAdapter; expose?: { tools?: boolean; reasoning?: boolean } } = {}) {
  const seen: Visitor[] = []
  const storeHours = defineTool({
    name: "store_hours",
    description: "Opening hours.",
    input: z.object({ day: z.string() }),
    run: async (_input, { user }: { user: Visitor }) => {
      seen.push(user)
      return { hours: "9-5", internalNote: "staff only" }
    },
  })
  const adapter = customAdapter ?? fakeAdapter()
  const chat = createMelony({
    platform: "anthropic",
    agentId: "agent_public",
    apiKey: "sk-test",
    environmentId: "env",
    auth: visitors({ origins: [SITE, OTHER_SITE], secret: SECRET, ...overrides }),
    tools: [storeHours],
    adapter,
    expose,
    log: () => {},
  })
  const handler = chat.handler()

  const call = (path: string, init: { method?: string; origin?: string; token?: string; body?: unknown; ip?: string } = {}) => {
    const headers = new Headers({ "content-type": "application/json" })
    if (init.origin !== undefined) headers.set("origin", init.origin)
    if (init.token) headers.set("authorization", `Bearer ${init.token}`)
    headers.set("x-forwarded-for", init.ip ?? "203.0.113.7")
    return handler(
      new Request(`https://chat.example.com/api/assistant${path}`, {
        method: init.method ?? "GET",
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
    )
  }
  const token = async (origin = SITE) => ((await (await call("/token", { method: "POST", origin })).json()) as { token: string }).token
  const send = (tok: string, message: string, options: { origin?: string; ip?: string; sessionId?: string } = {}) =>
    call(options.sessionId ? `/sessions/${options.sessionId}/messages` : "/sessions", {
      method: "POST",
      origin: options.origin ?? SITE,
      token: tok,
      body: { message },
      ip: options.ip,
    })

  return { call, token, send, seen, adapter, handler }
}

describe("visitors: setup", () => {
  it("needs a long secret and at least one valid origin", () => {
    expect(() => visitors({ origins: [SITE], secret: "short" })).toThrow(/32 characters/)
    expect(() => visitors({ origins: [], secret: SECRET })).toThrow(/origin/)
    expect(() => visitors({ origins: ["http://example.com"], secret: SECRET })).toThrow(/https/)
  })
})

describe("visitors: origin allowlist", () => {
  it("answers allowed origins with CORS headers, and preflights them", async () => {
    const { call } = setup()
    const preflight = await call("/sessions", { method: "OPTIONS", origin: SITE })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get("access-control-allow-origin")).toBe(SITE)
    expect(preflight.headers.get("access-control-allow-headers")).toContain("authorization")

    const minted = await call("/token", { method: "POST", origin: SITE })
    expect(minted.status).toBe(200)
    expect(minted.headers.get("access-control-allow-origin")).toBe(SITE)
  })

  it("refuses other origins and requests with no origin, without CORS headers", async () => {
    const { call } = setup()
    for (const origin of [EVIL, "", "null", "https://shop.example.com.evil.net"]) {
      const response = await call("/token", { method: "POST", origin })
      expect(response.status).toBe(403)
      expect(response.headers.get("access-control-allow-origin")).toBeNull()
    }
    const preflight = await call("/sessions", { method: "OPTIONS", origin: EVIL })
    expect(preflight.status).toBe(403)
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull()
  })

  it("binds a token to the site it was issued for", async () => {
    const { token, send } = setup()
    const shopToken = await token(SITE)
    expect((await send(shopToken, "hi", { origin: OTHER_SITE })).status).toBe(401)
    expect((await send(shopToken, "hi", { origin: SITE })).status).toBe(200)
  })

  it("stops honouring tokens once their site leaves the allowlist", async () => {
    const before = setup()
    const shopToken = await before.token(SITE)
    const after = setup({ origins: [OTHER_SITE] })
    const response = await after.send(shopToken, "hi", { origin: SITE })
    expect(response.status).toBe(403)
  })
})

describe("visitors: tokens", () => {
  it("refuses missing, forged, tampered and expired tokens", async () => {
    const { token, send, call } = setup()
    expect((await call("/sessions", { origin: SITE })).status).toBe(401)
    expect((await send("v1.e30.AAAA", "hi")).status).toBe(401)

    const valid = await token()
    const [version, payload, signature] = valid.split(".")
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString())
    const forgedPayload = Buffer.from(JSON.stringify({ ...claims, sub: "AAAAAAAAAAAAAAAAAAAAAA" })).toString("base64url")
    expect((await send(`${version}.${forgedPayload}.${signature}`, "hi")).status).toBe(401)

    const otherSecret = setup({ secret: "x".repeat(40) })
    expect((await otherSecret.send(valid, "hi")).status).toBe(401)

    const later = setup({ now: () => new Date(Date.now() + 31 * 86_400_000) })
    expect((await later.send(valid, "hi")).status).toBe(401)
  })
})

describe("visitors: what visitors see", () => {
  it("streams replies only: no tool calls, tool results or reasoning", async () => {
    const { token, send, seen } = setup()
    const events = await readSse(await send(await token(), "When are you open?"))
    expect(events.map((event) => event.type)).toEqual(["session", "status", "text.done", "turn"])
    const raw = JSON.stringify(events)
    expect(raw).not.toContain("Secret plan")
    expect(raw).not.toContain("staff only")
    expect(raw).not.toContain("store_hours")

    // The tool ran as an anonymous visitor, not as any user.
    expect(seen).toHaveLength(1)
    expect(seen[0]).toEqual({ id: expect.stringMatching(/^visitor:[A-Za-z0-9_-]{16,}$/), visitor: true })
  })

  it("stays replies only even when expose asks for tools and reasoning", async () => {
    const { token, send } = setup({ expose: { tools: true, reasoning: true } })
    const events = await readSse(await send(await token(), "When are you open?"))
    expect(events.map((event) => event.type)).toEqual(["session", "status", "text.done", "turn"])
  })

  it("strips tools and reasoning when reading a chat back", async () => {
    const { token, send, call } = setup()
    const tok = await token()
    const events = await readSse(await send(tok, "Hours?"))
    const sessionId = events[0]!.sessionId as string
    const read = (await (await call(`/sessions/${sessionId}`, { origin: SITE, token: tok })).json()) as { messages: Message[] }
    const raw = JSON.stringify(read)
    expect(raw).not.toContain("Secret plan")
    expect(raw).not.toContain("staff only")
    expect(read.messages[1]).toEqual({ id: expect.any(String), role: "assistant", content: "Open 9 to 5.", createdAt: "", parts: [{ type: "text", text: "Open 9 to 5." }] })
  })

  it("shows each visitor only their own chats", async () => {
    const { token, send, call } = setup()
    const alice = await token()
    const bob = await token()
    const aliceEvents = await readSse(await send(alice, "I'm Alice"))
    const aliceSession = aliceEvents[0]!.sessionId as string

    expect((await call(`/sessions/${aliceSession}`, { origin: SITE, token: bob })).status).toBe(404)
    expect((await send(bob, "hijack", { sessionId: aliceSession })).status).toBe(404)
    expect((await call(`/sessions/${aliceSession}/cancel`, { method: "POST", origin: SITE, token: bob })).status).toBe(404)

    const bobList = (await (await call("/sessions", { origin: SITE, token: bob })).json()) as { sessions: unknown[] }
    expect(bobList.sessions).toEqual([])
    const aliceList = (await (await call("/sessions", { origin: SITE, token: alice })).json()) as { sessions: { id: string }[] }
    expect(aliceList.sessions.map((session) => session.id)).toEqual([aliceSession])
  })
})

describe("visitors: daily caps", () => {
  it("caps each visitor", async () => {
    const { token, send } = setup({ limits: { perVisitor: 2, perIp: 100, perAgent: 100 } })
    const tok = await token()
    expect((await send(tok, "1")).status).toBe(200)
    expect((await send(tok, "2")).status).toBe(200)
    const third = await send(tok, "3")
    expect(third.status).toBe(429)
    expect(third.headers.get("access-control-allow-origin")).toBe(SITE)
    expect(((await third.json()) as { error: string }).error).toMatch(/today’s message limit/)
    // A fresh visitor from another IP is not affected.
    expect((await send(await token(), "hi", { ip: "198.51.100.1" })).status).toBe(200)
  })

  it("caps each IP address across visitors", async () => {
    const { token, send } = setup({ limits: { perVisitor: 100, perIp: 2, perAgent: 100 } })
    expect((await send(await token(), "1")).status).toBe(200)
    expect((await send(await token(), "2")).status).toBe(200)
    expect((await send(await token(), "3")).status).toBe(429)
    expect((await send(await token(), "4", { ip: "198.51.100.1" })).status).toBe(200)
  })

  it("caps the whole agent per day, and resets the next day", async () => {
    let now = new Date("2026-03-01T12:00:00Z")
    const { token, send } = setup({ limits: { perVisitor: 100, perIp: 100, perAgent: 2 }, now: () => now })
    expect((await send(await token(), "1", { ip: "10.0.0.1" })).status).toBe(200)
    expect((await send(await token(), "2", { ip: "10.0.0.2" })).status).toBe(200)
    const busy = await send(await token(), "3", { ip: "10.0.0.3" })
    expect(busy.status).toBe(429)
    expect(((await busy.json()) as { error: string }).error).toMatch(/very busy/)
    now = new Date("2026-03-02T00:00:01Z")
    expect((await send(await token(), "4", { ip: "10.0.0.4" })).status).toBe(200)
  })

  it("never runs the agent for a refused message", async () => {
    const adapter = fakeAdapter()
    const createSession = vi.spyOn(adapter, "createSession")
    const { token, send } = setup({ adapter, limits: { perVisitor: 1 } })
    const tok = await token()
    await readSse(await send(tok, "1"))
    expect((await send(tok, "2")).status).toBe(429)
    expect(createSession).toHaveBeenCalledTimes(1)
  })
})

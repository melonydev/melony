import type { User } from "@melony/core"
import { describe, expect, it, vi } from "vitest"
import type { PlatformAdapter } from "../src/adapters/types.js"
import { createMelony, type Starters, visitors } from "../src/index.js"

const adapter: PlatformAdapter = {
  platform: "anthropic",
  createSession: async () => "sesn_1",
  async *runTurn() {},
  cancelTurn: async () => {},
  listMessages: async () => [],
}
const agent = { platform: "anthropic", agentId: "agent", apiKey: "sk-test", environmentId: "env", adapter } as const

function setup(starters?: Starters<User>, user: User | null = { id: "user_1", role: "admin" }) {
  const log = vi.fn()
  const handler = createMelony({ ...agent, auth: () => user, starters, log }).handler()
  const get = (path = "/starters") => handler(new Request(`https://app.example.com/api/assistant${path}`))
  return { get, handler, log }
}

describe("starters", () => {
  it("sends a fixed list, without blanks or repeats", async () => {
    const response = await setup(["Where is my order?", " ", " Where is my order? ", "Opening hours?"]).get()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ starters: ["Where is my order?", "Opening hours?"] })
  })

  it("asks a function with the user and the page's language", async () => {
    const starters = vi.fn(async () => ["Hi"])
    const { get } = setup(starters)
    expect(await (await get("/starters?lang=ka")).json()).toEqual({ starters: ["Hi"] })
    expect(starters).toHaveBeenLastCalledWith({ id: "user_1", role: "admin" }, { lang: "ka" })
    await get()
    expect(starters).toHaveBeenLastCalledWith({ id: "user_1", role: "admin" }, { lang: undefined })
  })

  it("sends none when not set, and none when the function throws", async () => {
    expect(await (await setup().get()).json()).toEqual({ starters: [] })
    const { get, log } = setup(() => {
      throw new Error("db down")
    })
    const response = await get()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ starters: [] })
    expect(log).toHaveBeenCalledWith("Starters failed", "db down")
  })

  it("answers 401 to nobody, and only to GET", async () => {
    const starters = vi.fn(() => ["Hi"])
    expect((await setup(starters, null).get()).status).toBe(401)
    expect(starters).not.toHaveBeenCalled()
    const post = new Request("https://app.example.com/api/assistant/starters", { method: "POST" })
    expect((await setup(["Hi"]).handler(post)).status).toBe(404)
  })

  it("never shadows a chat with that ID", async () => {
    expect((await setup(["Hi"]).get("/sessions/starters")).status).toBe(404)
  })

  it("reaches visitors without counting toward their caps", async () => {
    const consume = vi.fn(async () => null)
    const origin = "https://shop.example.com"
    const handler = createMelony({
      ...agent,
      auth: visitors({ origins: [origin], secret: "s".repeat(40), usage: { consume } }),
      starters: ["Opening hours?"],
    }).handler()
    const url = "https://chat.example.com/api/assistant"
    const { token } = (await (await handler(new Request(`${url}/token`, { method: "POST", headers: { origin } }))).json()) as { token: string }
    const response = await handler(new Request(`${url}/starters`, { headers: { origin, authorization: `Bearer ${token}` } }))
    expect(response.headers.get("access-control-allow-origin")).toBe(origin)
    expect(await response.json()).toEqual({ starters: ["Opening hours?"] })
    expect(consume).not.toHaveBeenCalled()
  })
})

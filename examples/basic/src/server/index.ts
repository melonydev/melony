import { serve } from "@hono/node-server"
import { createMelony } from "@melony/server"
import { Hono } from "hono"
import { tools } from "./tools.ts"

const required = ["ANTHROPIC_API_KEY", "MELONY_AGENT_ID", "MELONY_ENVIRONMENT_ID"] as const
const missing = required.filter((name) => !process.env[name])
if (missing.length) {
  console.error(`Missing ${missing.join(", ")}. Copy .env.example to .env and fill it in.`)
  process.exit(1)
}

const melony = createMelony({
  platform: "anthropic",
  agentId: process.env.MELONY_AGENT_ID!,
  apiKey: process.env.ANTHROPIC_API_KEY!,
  environmentId: process.env.MELONY_ENVIRONMENT_ID!,
  vaultId: process.env.MELONY_VAULT_ID || undefined,
  // Replace this with your real auth: read your session cookie or verify your
  // JWT here. This demo trusts a header so you can switch users in the page.
  user: (request) => {
    const id = request.headers.get("x-demo-user")
    return id === "alice" || id === "bob" ? { id } : null
  },
  tools,
})

const app = new Hono()
const handler = melony.handler()
app.all("/api/assistant/*", (c) => handler(c.req.raw))
app.get("/api/health", (c) => c.text("ok"))

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, () => {
  console.log(`Melony example server on http://localhost:${port}`)
})

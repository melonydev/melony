import { serve } from "@hono/node-server"
import { createMelony } from "@melony/server"
import { Hono } from "hono"
import { platformConfig } from "./config.ts"
import { tools } from "./tools.ts"

const config = platformConfig()

const melony = createMelony({
  ...config,
  // Replace this with your real auth: read your session cookie or verify your
  // JWT here. This demo trusts a header so you can switch users in the page.
  auth: (request) => {
    const id = request.headers.get("x-demo-user")
    return id === "alice" || id === "bob" ? { id } : null
  },
  tools,
  // Users may attach images and text files (and PDFs on Anthropic). Never stored here.
  attachments: true,
})

const app = new Hono()
const handler = melony.handler()
app.all("/api/assistant/*", (c) => handler(c.req.raw))
app.get("/api/health", (c) => c.text("ok"))

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, () => {
  console.log(`Melony example server on http://localhost:${port} (${config.platform})`)
})

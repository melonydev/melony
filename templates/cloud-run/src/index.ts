import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { serve } from "@hono/node-server"
import { firestoreSessionStore, firestoreUsageStore } from "@melony/firestore"
import { createMelony, createVisitorChat, MemorySessionStore, MemoryUsageStore } from "@melony/server"
import { widgetDir } from "@melony/widget"
import { initializeApp } from "firebase-admin/app"
import { getFirestore } from "firebase-admin/firestore"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { signedInUser } from "./auth.ts"
import { loadConfig } from "./config.ts"
import { appTools, websiteTools } from "./tools.ts"

const config = loadConfig()

// On Cloud Run this uses the service's own identity, in the same project.
// Locally, FIRESTORE_EMULATOR_HOST points it at the emulator.
const firebase = initializeApp()
const db = config.store === "firestore" ? getFirestore(firebase) : null

const app = new Hono()

app.get("/health", (c) => c.text("ok"))

// ── In-app assistant: your signed-in users ──────────────────────────────────
if (config.app) {
  const { origins, ...agent } = config.app
  const assistant = createMelony({
    ...agent,
    user: signedInUser(firebase, config.devUser),
    tools: appTools,
    sessions: db ? firestoreSessionStore(db, { collection: "melony_sessions" }) : new MemorySessionStore(),
  })
  const handler = assistant.handler()
  // Your app's own origins, if it runs on another domain than this service.
  if (origins.length) {
    app.use("/api/assistant/*", cors({ origin: origins, allowHeaders: ["authorization", "content-type"], maxAge: 600 }))
  }
  app.all("/api/assistant/*", (c) => handler(c.req.raw))
}

// ── Website chat: anonymous visitors on your allowed origins ────────────────
if (config.website) {
  const { origins, secret, limits, ...agent } = config.website
  const site = createVisitorChat({
    ...agent,
    origins,
    secret,
    limits,
    tools: websiteTools,
    sessions: db
      ? firestoreSessionStore(db, { collection: "melony_visitor_sessions" })
      : new MemorySessionStore(),
    usage: db ? firestoreUsageStore(db, { collection: "melony_usage" }) : new MemoryUsageStore(),
  })
  const handler = site.handler()
  app.all("/api/site/*", (c) => handler(c.req.raw))
}

// ── The widget's files, served from this service ────────────────────────────
//   <script src="https://chat.example.com/embed/v1.js" async></script>
const WIDGET_FILES: Record<string, string> = {
  "/embed/v1.js": "public, max-age=300",
  "/embed/v1/app.js": "public, max-age=3600",
}
app.get("/embed/*", async (c) => {
  const cacheControl = WIDGET_FILES[c.req.path]
  if (!cacheControl || !config.website) return c.notFound()
  const body = await readFile(join(widgetDir, c.req.path))
  return c.body(body, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": cacheControl })
})

serve({ fetch: app.fetch, port: config.port }, () => {
  const parts = [config.app && "in-app assistant", config.website && "website chat"].filter(Boolean)
  console.log(`Melony on :${config.port} (${parts.join(" + ")}, ${config.store} store)`)
})

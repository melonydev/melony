import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { serve } from "@hono/node-server"
import { firestoreSessionStore, firestoreUsageStore } from "@melony/firestore"
import { createMelony, MemorySessionStore, MemoryUsageStore, visitors } from "@melony/server"
import { widgetDir } from "@melony/widget"
import { initializeApp } from "firebase-admin/app"
import { getFirestore } from "firebase-admin/firestore"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { signedInUser } from "./auth.ts"
import { loadConfig } from "./config.ts"
import { tools } from "./tools.ts"

const config = loadConfig()

// On Cloud Run this uses the service's own identity, in the same project.
// Locally, FIRESTORE_EMULATOR_HOST points it at the emulator.
const firebase = initializeApp()
const db = config.store === "firestore" ? getFirestore(firebase) : null

const app = new Hono()

app.get("/health", (c) => c.text("ok"))

// ── Who is asking: your signed-in users (src/auth.ts), or anonymous visitors ──
const assistant = createMelony({
  ...config.agent,
  auth: config.visitors
    ? visitors({
        origins: config.origins,
        secret: config.visitors.secret,
        limits: config.visitors.limits,
        usage: db ? firestoreUsageStore(db, { collection: "melony_usage" }) : new MemoryUsageStore(),
      })
    : signedInUser(firebase, config.devUser),
  tools,
  sessions: db ? firestoreSessionStore(db, { collection: "melony_sessions" }) : new MemorySessionStore(),
})
const handler = assistant.handler()
// Signed-in users on another domain than this service. (Visitors get CORS from visitors().)
if (!config.visitors && config.origins.length) {
  app.use("/api/assistant/*", cors({ origin: config.origins, allowHeaders: ["authorization", "content-type"], maxAge: 600 }))
}
app.all("/api/assistant/*", (c) => handler(c.req.raw))

// ── The widget's files, served from this service ────────────────────────────
//   <script src="https://chat.example.com/embed/v1.js" async></script>
// Signed-in users also give it a token: data-token-url, or window.MelonyChat.getToken.
const WIDGET_FILES: Record<string, string> = {
  "/embed/v1.js": "public, max-age=300",
  "/embed/v1/app.js": "public, max-age=3600",
}
app.get("/embed/*", async (c) => {
  const cacheControl = WIDGET_FILES[c.req.path]
  if (!cacheControl) return c.notFound()
  const body = await readFile(join(widgetDir, c.req.path))
  return c.body(body, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": cacheControl })
})

serve({ fetch: app.fetch, port: config.port }, () => {
  const who = config.visitors ? "anonymous visitors" : "signed-in users"
  console.log(`Melony on :${config.port} (${who}, ${config.store} store)`)
})

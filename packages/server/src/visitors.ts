import type { ToolDefinition } from "@melony/core"
import { type AgentOptions, chatHandler, checkToolNames, createAdapter } from "./melony.js"
import { defaultLogger } from "./redact.js"
import { MemorySessionStore } from "./sessions.js"
import { json } from "./sse.js"
import { type Tool, toolDefinitions } from "./tool.js"

// Website visitors: anonymous people on the customer's own website, chatting
// through the script-tag widget. They are not users of the customer's app and
// get none of a user's access. See CONSTITUTION.md → Website visitors.

/** The caller a visitor tool sees. Anonymous: an ID from a signed token, nothing else. */
export type Visitor = { id: string; visitor: true }

export type VisitorLimits = {
  /** Messages one visitor may send per UTC day. Default 30. */
  perVisitor?: number
  /** Messages one IP address may send per UTC day (stored only as a hash). Default 60. */
  perIp?: number
  /** Messages all visitors together may send per UTC day. Default 300. */
  perAgent?: number
}

export type VisitorChatOptions = AgentOptions & {
  /**
   * Website origins the chat may run on, e.g. ["https://example.com"]. Requests
   * from any other origin are refused, and get no CORS headers.
   */
  origins: string[]
  /** Signs visitor tokens. At least 32 random characters, from a secret store. */
  secret: string
  /** Tools anonymous visitors may cause to run. Anything they do, any stranger can ask for. */
  tools?: Tool<any, Visitor>[]
  limits?: VisitorLimits
  /** Where the daily counters live. Defaults to in-memory (one instance only). */
  usage?: UsageStore
  /** The caller's IP. Defaults to the last `X-Forwarded-For` entry, as Cloud Run sets it. */
  clientIp?: (request: Request) => string
  /** For tests. */
  now?: () => Date
}

export type VisitorChat = {
  /** A fetch handler. Mount it under any path, e.g. `/api/site/*`. */
  handler: () => (request: Request) => Promise<Response>
  toolDefinitions: () => ToolDefinition[]
}

export type UsageCounter = { key: string; limit: number; message: string }

/** Atomic daily counters shared by every server instance. */
export interface UsageStore {
  /** Counts one message against every counter, or returns the first counter that is full. */
  consume(day: string, counters: UsageCounter[]): Promise<UsageCounter | null>
}

/** In-memory counters for development and single-instance servers. */
export class MemoryUsageStore implements UsageStore {
  private readonly counts = new Map<string, number>()

  async consume(day: string, counters: UsageCounter[]) {
    const keys = counters.map((counter) => `${day}_${counter.key}`)
    const blocked = counters.find((counter, index) => (this.counts.get(keys[index]!) ?? 0) >= counter.limit)
    if (blocked) return blocked
    for (const key of keys) this.counts.set(key, (this.counts.get(key) ?? 0) + 1)
    // Old days are never read again.
    for (const key of this.counts.keys()) if (!key.startsWith(day)) this.counts.delete(key)
    return null
  }
}

export const VISITOR_DEFAULTS = { perVisitor: 30, perIp: 60, perAgent: 300 } as const
const MAX_ORIGINS = 20
const HISTORY_LIMIT = 20
const TOKEN_TTL_SECONDS = 30 * 86_400
const NOT_ENABLED = "This chat isn’t enabled on this website."
const LIMIT_REACHED = "You’ve reached today’s message limit. Please try again tomorrow."
const BUSY = "This chat is very busy today. Please try again tomorrow."

export function createVisitorChat(options: VisitorChatOptions): VisitorChat {
  const log = options.log ?? defaultLogger
  const tools = options.tools ?? []
  checkToolNames(tools)
  if (!options.secret || options.secret.length < 32) {
    throw new Error("createVisitorChat: secret must be at least 32 characters.")
  }
  const origins = parseOrigins(options.origins)
  if (!origins.length) throw new Error("createVisitorChat: add at least one website origin.")

  const limits = { ...VISITOR_DEFAULTS, ...options.limits }
  const usage = options.usage ?? new MemoryUsageStore()
  const now = options.now ?? (() => new Date())
  const clientIp = options.clientIp ?? lastForwardedFor
  const key = hmacKey(options.secret)

  const chat = chatHandler<Visitor>({
    adapter: options.adapter ?? createAdapter(options, log),
    store: options.sessions ?? new MemorySessionStore(),
    tools,
    // Visitors see replies only. Not configurable.
    expose: {},
    log,
    historyLimit: HISTORY_LIMIT,
    unauthorized: "Start a new chat.",
    identify: async (request) => {
      const origin = requestOrigin(request)
      const claims = await verifyToken(await key, bearer(request), now())
      // A token works only on the site it was issued for, and only while that site is allowed.
      if (!claims || claims.origin !== origin || !origins.includes(claims.origin)) return null
      return { id: `visitor:${claims.sub}`, visitor: true }
    },
    beforeMessage: async (visitor, request) => {
      const ipHash = await hmacHex(await key, `ip:${clientIp(request) || "unknown"}`)
      const blocked = await usage.consume(now().toISOString().slice(0, 10), [
        { key: `a_${options.agentId}`, limit: limits.perAgent, message: BUSY },
        { key: `ip_${ipHash.slice(0, 32)}`, limit: limits.perIp, message: LIMIT_REACHED },
        { key: `v_${visitor.id.slice("visitor:".length)}`, limit: limits.perVisitor, message: LIMIT_REACHED },
      ])
      return blocked ? json({ error: blocked.message }, 429) : null
    },
  })

  const handle = async (request: Request): Promise<Response> => {
    const origin = requestOrigin(request)
    if (!origin || !origins.includes(origin)) {
      // No CORS headers: the browser keeps the page from reading even this.
      return json({ error: NOT_ENABLED }, 403)
    }
    const cors = corsHeaders(origin)

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })

    if (request.method === "POST" && /\/token\/?$/.test(new URL(request.url).pathname)) {
      const visitorId = randomId()
      const token = await signToken(await key, { sub: visitorId, origin }, now())
      return withHeaders(json({ token }), cors)
    }

    return withHeaders(await chat(request), cors)
  }

  return {
    handler: () => handle,
    toolDefinitions: () => toolDefinitions(tools, options.platform),
  }
}

// ── Origins ─────────────────────────────────────────────────────────────────

/** `example.com` or `https://example.com/path` → `https://example.com`. */
export function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim()
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new Error(`"${trimmed}" is not a website address.`)
  }
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) {
    throw new Error(`Use https:// for "${trimmed}".`)
  }
  if (url.username || url.password) throw new Error(`"${trimmed}" is not a website address.`)
  return url.origin
}

export function parseOrigins(values: readonly string[]): string[] {
  const origins = [...new Set(values.filter((value) => value.trim()).map(normalizeOrigin))]
  if (origins.length > MAX_ORIGINS) throw new Error(`Allow at most ${MAX_ORIGINS} website origins.`)
  return origins
}

/** The page's origin as the browser reports it. Same-origin GETs carry no Origin header. */
function requestOrigin(request: Request): string {
  const origin = request.headers.get("origin")
  if (origin && origin !== "null") return origin
  if (request.headers.get("sec-fetch-site") === "same-origin") return new URL(request.url).origin
  return ""
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "600",
    vary: "Origin",
  }
}

function withHeaders(response: Response, headers: Record<string, string>) {
  const merged = new Headers(response.headers)
  for (const [name, value] of Object.entries(headers)) merged.set(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged })
}

function lastForwardedFor(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")
  return forwarded?.split(",").at(-1)?.trim() ?? ""
}

function bearer(request: Request) {
  const header = request.headers.get("authorization") ?? ""
  return header.startsWith("Bearer ") ? header.slice(7).trim() : ""
}

// ── Visitor tokens ──────────────────────────────────────────────────────────
// `v1.<payload>.<signature>`, HMAC-SHA256 over "v1.<payload>". Web Crypto only.

type Claims = { sub: string; origin: string; iat: number; exp: number }

const encoder = new TextEncoder()

function hmacKey(secret: string) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ])
}

export async function signToken(key: CryptoKey, claims: { sub: string; origin: string }, at: Date) {
  const iat = Math.floor(at.getTime() / 1000)
  const payload = base64url(encoder.encode(JSON.stringify({ ...claims, iat, exp: iat + TOKEN_TTL_SECONDS })))
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`v1.${payload}`)))
  return `v1.${payload}.${base64url(signature)}`
}

export async function verifyToken(key: CryptoKey, token: string, at: Date): Promise<Claims | null> {
  const [version, payload, signature] = token.split(".")
  if (version !== "v1" || !payload || !signature || token.length > 2048) return null
  try {
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64url(signature), encoder.encode(`v1.${payload}`))
    if (!valid) return null
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as Partial<Claims>
    if (typeof claims.sub !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(claims.sub)) return null
    if (typeof claims.origin !== "string" || typeof claims.exp !== "number") return null
    if (claims.exp * 1000 <= at.getTime()) return null
    return claims as Claims
  } catch {
    return null
  }
}

async function hmacHex(key: CryptoKey, value: string) {
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}

function randomId() {
  return base64url(crypto.getRandomValues(new Uint8Array(16)))
}

function base64url(bytes: Uint8Array) {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64url(text: string) {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}



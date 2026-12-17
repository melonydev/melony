import type { AgentOptions, VisitorLimits } from "@melony/server"

// Every setting comes from the environment. On Cloud Run, plain settings come
// from env.yaml and the secrets from Secret Manager (see scripts/setup.sh).
//
// One service runs one agent for one kind of caller (MELONY_AUTH):
//  - "users":    your signed-in users, through your auth (src/auth.ts).
//  - "visitors": anonymous visitors on your website, capped per day.
// Both use the same widget and API. Need both? Deploy this template twice:
// two agents, two keys, two services.

export type Config = {
  port: number
  onCloudRun: boolean
  agent: AgentOptions
  /** Signed-in users, or anonymous website visitors. */
  auth: "users" | "visitors"
  /** The sites the chat may run on (CORS). Required for visitors. */
  origins: string[]
  /** Visitors only. */
  visitors: { secret: string; limits: VisitorLimits } | null
  /** "firestore" on Cloud Run; "memory" for local runs without Firestore. */
  store: "firestore" | "memory"
  /** Local development, users only: treat every request as this user. Ignored on Cloud Run. */
  devUser: string | undefined
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const value = (name: string) => env[name]?.trim() || undefined
  const list = (name: string) => (value(name) ?? "").split(",").map((item) => item.trim()).filter(Boolean)
  const required = (name: string) => value(name) ?? fail(`${name} is not set.`)
  const number = (name: string) => {
    const raw = value(name)
    if (raw === undefined) return undefined
    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed < 1) fail(`${name} must be a whole number above 0.`)
    return parsed
  }
  const onCloudRun = Boolean(env.K_SERVICE)

  const auth = value("MELONY_AUTH")
  if (auth !== "users" && auth !== "visitors") {
    fail(`MELONY_AUTH must be "users" (signed in, through src/auth.ts) or "visitors" (anonymous).`)
  }

  const platform = value("MELONY_PLATFORM") ?? "anthropic"
  if (platform !== "anthropic" && platform !== "openai") fail(`MELONY_PLATFORM must be "anthropic" or "openai".`)

  const agentId = required("AGENT_ID")
  const agent: AgentOptions =
    platform === "anthropic"
      ? {
          platform,
          agentId,
          apiKey: required("ANTHROPIC_API_KEY"),
          environmentId: required("ANTHROPIC_ENVIRONMENT_ID"),
          vaultId: value("ANTHROPIC_VAULT_ID"),
          // Only for local tests against a mock of the platform API.
          baseURL: onCloudRun ? undefined : value("ANTHROPIC_API_URL"),
        }
      : {
          platform,
          agentId,
          apiKey: required("OPENAI_API_KEY"),
          useHostedEnvironment: value("OPENAI_USE_HOSTED_ENVIRONMENT") === "true",
          vaultId: value("OPENAI_VAULT_ID"),
          baseURL: onCloudRun ? undefined : value("OPENAI_API_URL"),
        }

  const origins = list("ORIGINS")
  if (auth === "visitors" && origins.length === 0) fail("Set ORIGINS: the website origins the chat may run on.")

  const store = value("SESSION_STORE") ?? (onCloudRun ? "firestore" : "memory")
  if (store !== "firestore" && store !== "memory") fail(`SESSION_STORE must be "firestore" or "memory".`)
  if (onCloudRun && store === "memory") fail("Cloud Run runs several instances: use SESSION_STORE=firestore.")

  return {
    port: Number(env.PORT ?? 8080),
    onCloudRun,
    agent,
    auth,
    origins,
    visitors:
      auth === "visitors"
        ? {
            secret: required("VISITOR_TOKEN_SECRET"),
            limits: {
              perVisitor: number("VISITOR_DAILY_LIMIT"),
              perIp: number("IP_DAILY_LIMIT"),
              perAgent: number("WEBSITE_DAILY_LIMIT"),
            },
          }
        : null,
    store,
    devUser: onCloudRun || auth !== "users" ? undefined : value("DEV_USER"),
  }
}

function fail(message: string): never {
  console.error(`[config] ${message}`)
  process.exit(1)
}

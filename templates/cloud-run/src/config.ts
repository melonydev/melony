import type { AgentOptions, VisitorLimits } from "@melony/server"

// Every setting comes from the environment. On Cloud Run, plain settings come
// from env.yaml and the two secrets from Secret Manager (see scripts/setup.sh).

export type Config = {
  port: number
  onCloudRun: boolean
  /** In-app assistant for your signed-in users, or null if not configured. */
  app: (AgentOptions & { origins: string[] }) | null
  /** Website chat for anonymous visitors, or null if not configured. */
  website: (AgentOptions & { origins: string[]; secret: string; limits: VisitorLimits }) | null
  /** "firestore" on Cloud Run; "memory" for local runs without Firestore. */
  store: "firestore" | "memory"
  /** Local development only: treat every request as this user. Ignored on Cloud Run. */
  devUser: string | undefined
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const value = (name: string) => env[name]?.trim() || undefined
  const list = (name: string) => (value(name) ?? "").split(",").map((item) => item.trim()).filter(Boolean)
  const number = (name: string) => {
    const raw = value(name)
    if (raw === undefined) return undefined
    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed < 1) fail(`${name} must be a whole number above 0.`)
    return parsed
  }
  const onCloudRun = Boolean(env.K_SERVICE)

  const platform = value("MELONY_PLATFORM") ?? "anthropic"
  if (platform !== "anthropic" && platform !== "openai") fail(`MELONY_PLATFORM must be "anthropic" or "openai".`)

  const agent = (agentId: string): AgentOptions =>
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

  function required(name: string) {
    const found = value(name)
    if (!found) fail(`${name} is not set.`)
    return found
  }

  const appAgent = value("APP_AGENT_ID")
  const websiteAgent = value("WEBSITE_AGENT_ID")
  if (!appAgent && !websiteAgent) fail("Set APP_AGENT_ID, WEBSITE_AGENT_ID, or both.")
  if (appAgent && websiteAgent && appAgent === websiteAgent) {
    fail("Use a separate agent for the website: anonymous visitors can ask it to use any tool it has.")
  }

  const store = value("SESSION_STORE") ?? (onCloudRun ? "firestore" : "memory")
  if (store !== "firestore" && store !== "memory") fail(`SESSION_STORE must be "firestore" or "memory".`)
  if (onCloudRun && store === "memory") fail("Cloud Run runs several instances: use SESSION_STORE=firestore.")

  return {
    port: Number(env.PORT ?? 8080),
    onCloudRun,
    app: appAgent ? { ...agent(appAgent), origins: list("APP_ORIGINS") } : null,
    website: websiteAgent
      ? {
          ...agent(websiteAgent),
          origins: list("WEBSITE_ORIGINS"),
          secret: required("VISITOR_TOKEN_SECRET"),
          limits: {
            perVisitor: number("VISITOR_DAILY_LIMIT"),
            perIp: number("IP_DAILY_LIMIT"),
            perAgent: number("WEBSITE_DAILY_LIMIT"),
          },
        }
      : null,
    store,
    devUser: onCloudRun ? undefined : value("DEV_USER"),
  }
}

function fail(message: string): never {
  console.error(`[config] ${message}`)
  process.exit(1)
}

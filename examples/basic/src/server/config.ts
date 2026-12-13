import type { MelonyOptions } from "@melony/server"

type PlatformConfig = Pick<
  MelonyOptions,
  "platform" | "agentId" | "apiKey" | "environmentId" | "vaultId" | "useHostedEnvironment" | "baseURL"
>

/** Reads the platform settings from the environment, or exits with what is missing. */
export function platformConfig(): PlatformConfig {
  const platform = process.env.MELONY_PLATFORM ?? "anthropic"
  const env = (name: string) => process.env[name]?.trim() || undefined

  const require = (names: string[]) => {
    const missing = names.filter((name) => !env(name))
    if (missing.length) {
      console.error(
        `Missing ${missing.join(", ")} for MELONY_PLATFORM=${platform}. Copy .env.example to .env and fill it in.`,
      )
      process.exit(1)
    }
  }

  if (platform === "anthropic") {
    require(["ANTHROPIC_API_KEY", "ANTHROPIC_AGENT_ID", "ANTHROPIC_ENVIRONMENT_ID"])
    return {
      platform,
      apiKey: env("ANTHROPIC_API_KEY")!,
      agentId: env("ANTHROPIC_AGENT_ID")!,
      environmentId: env("ANTHROPIC_ENVIRONMENT_ID")!,
      vaultId: env("ANTHROPIC_VAULT_ID"),
      // Only for testing against a local mock of the platform API.
      baseURL: env("ANTHROPIC_API_URL"),
    }
  }

  if (platform === "openai") {
    require(["OPENAI_API_KEY", "OPENAI_AGENT_ID"])
    return {
      platform,
      apiKey: env("OPENAI_API_KEY")!,
      agentId: env("OPENAI_AGENT_ID")!,
      useHostedEnvironment: env("OPENAI_USE_HOSTED_ENVIRONMENT") === "true",
      vaultId: env("OPENAI_VAULT_ID"),
      baseURL: env("OPENAI_API_URL"),
    }
  }

  console.error(`MELONY_PLATFORM must be "anthropic" or "openai", not "${platform}".`)
  process.exit(1)
}

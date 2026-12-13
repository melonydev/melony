import type { PlatformAdapter } from "./types.js"

export type OpenAIAdapterOptions = {
  agentId: string
  apiKey: string
  vaultId?: string
  baseURL?: string
}

/**
 * OpenAI Agents API adapter: the next step. It will implement the same
 * PlatformAdapter as the Anthropic one (port of melony-chat's openai-agents.ts).
 */
export function createOpenAIAdapter(_options: OpenAIAdapterOptions): PlatformAdapter {
  throw new Error(
    'The OpenAI Agents API adapter is not available yet. Use platform: "anthropic" for now.',
  )
}

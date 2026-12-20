import { z } from "zod"
import type { AnthropicToolDefinition, OpenAIToolDefinition, Platform, User } from "@melony/core"

/** What a tool's `run` receives besides its input. */
export type ToolContext<U extends User = User> = {
  /** The signed-in user, from your `user(req)` function. Never from the model. */
  user: U
  /** The platform session this call belongs to. */
  sessionId: string
  /** Aborts when the browser disconnects or the turn is cancelled. */
  signal: AbortSignal
}

export type Tool<Input = unknown, U extends User = User> = {
  name: string
  description: string
  /** Shown to the user while the tool runs, e.g. "Checking your orders". */
  label?: string
  /** Sends the result to the browser, to be drawn by the chat's component of this name. */
  widget?: string
  input: z.ZodType<Input>
  run: (input: Input, context: ToolContext<U>) => unknown | Promise<unknown>
  // Reserved: `needsApproval` will let a person approve a call before it runs.
}

/**
 * A custom tool that runs in your own server process, with your own user.
 * Add the same name, description and input schema to the agent on the platform
 * (`melony.toolDefinitions()` prints them).
 */
export function defineTool<Schema extends z.ZodType, U extends User = User>(tool: {
  name: string
  description: string
  /**
   * Optional. Shown to the user beside the thinking dots while the tool runs,
   * e.g. "Checking your orders". Written for end users, and shown to visitors too.
   */
  label?: string
  /**
   * Optional. When the tool succeeds, its result goes to the browser and the chat draws it
   * with your component registered under this name (`widgets` in @melony/react). The result
   * reaches every browser, visitors included, so return only what the user may see.
   */
  widget?: string
  input: Schema
  run: (input: z.output<Schema>, context: ToolContext<U>) => unknown | Promise<unknown>
}): Tool<z.output<Schema>, U> {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(tool.name)) {
    throw new Error(`Tool name "${tool.name}" must be 1-64 letters, digits, "_" or "-".`)
  }
  if (tool.label !== undefined && !tool.label.trim()) {
    throw new Error(`Tool "${tool.name}" has an empty label. Leave it out instead.`)
  }
  if (tool.widget !== undefined && !tool.widget.trim()) {
    throw new Error(`Tool "${tool.name}" has an empty widget name. Leave it out instead.`)
  }
  return tool as unknown as Tool<z.output<Schema>, U>
}

/** The platform's JSON shape for each tool, to paste into the agent's config. */
export function toolDefinitions(tools: readonly Tool<any, any>[], platform: "anthropic"): AnthropicToolDefinition[]
export function toolDefinitions(tools: readonly Tool<any, any>[], platform: "openai"): OpenAIToolDefinition[]
export function toolDefinitions(
  tools: readonly Tool<any, any>[],
  platform: Platform,
): (AnthropicToolDefinition | OpenAIToolDefinition)[]
export function toolDefinitions(tools: readonly Tool<any, any>[], platform: Platform) {
  return tools.map((tool) => {
    const { $schema: _ignored, ...schema } = z.toJSONSchema(tool.input, { io: "input" }) as Record<
      string,
      unknown
    >
    return platform === "openai"
      ? { type: "function", name: tool.name, description: tool.description, parameters: schema }
      : { type: "custom", name: tool.name, description: tool.description, input_schema: schema }
  })
}

export type ToolOutcome = { output: string; isError: boolean }

/** Look up, validate and run one call. Never throws: failures become error results for the agent. */
export async function executeTool(
  tools: readonly Tool<any, any>[],
  call: { name: string; input: unknown },
  context: ToolContext<any>,
  log: (label: string, detail: string) => void,
): Promise<ToolOutcome> {
  const tool = tools.find((candidate) => candidate.name === call.name)
  if (!tool) {
    return { output: `Unknown tool "${call.name}". This server does not run it.`, isError: true }
  }

  const parsed = tool.input.safeParse(call.input)
  if (!parsed.success) {
    return { output: `Invalid input for ${tool.name}: ${z.prettifyError(parsed.error)}`, isError: true }
  }

  try {
    const result = await tool.run(parsed.data, context)
    return { output: stringify(result), isError: false }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log(`Tool ${tool.name} failed`, message)
    return { output: `${tool.name} failed: ${message}`, isError: true }
  }
}

function stringify(value: unknown) {
  if (value === undefined || value === null) return "(no output)"
  if (typeof value === "string") return value || "(no output)"
  return JSON.stringify(value)
}

/** A tool result as the browser gets it: JSON when it parses, else the text. */
export function widgetData(output: unknown): unknown {
  if (typeof output !== "string") return output ?? null
  try {
    return JSON.parse(output)
  } catch {
    return output
  }
}

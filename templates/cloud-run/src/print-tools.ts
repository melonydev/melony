import { toolDefinitions } from "@melony/server"
import { tools } from "./tools.ts"

// Add these to your agent on the platform. Melony never edits your agents.
const platform = process.env.MELONY_PLATFORM === "openai" ? "openai" : "anthropic"
console.log(JSON.stringify(toolDefinitions(tools, platform), null, 2))

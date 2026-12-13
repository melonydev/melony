import { toolDefinitions } from "@melony/server"
import { tools } from "./tools.ts"

// Melony connects to your agent; it never edits it. Add these tools to the
// agent on the platform so it can call them. MELONY_PLATFORM picks the shape.
const platform = process.env.MELONY_PLATFORM === "openai" ? "openai" : "anthropic"
console.log(JSON.stringify(toolDefinitions(tools, platform), null, 2))

import { toolDefinitions } from "@melony/server"
import { tools } from "./tools.ts"

// Melony connects to your agent; it never edits it. Add these custom tools to
// the agent in the Claude Console (or your agent config) so it can call them.
console.log(JSON.stringify(toolDefinitions(tools), null, 2))

import { toolDefinitions } from "@melony/server"
import { appTools, websiteTools } from "./tools.ts"

// Add these to your agents on the platform. Melony never edits your agents.
const platform = process.env.MELONY_PLATFORM === "openai" ? "openai" : "anthropic"
console.log("In-app agent (APP_AGENT_ID):")
console.log(JSON.stringify(toolDefinitions(appTools, platform), null, 2))
console.log("\nWebsite agent (WEBSITE_AGENT_ID):")
console.log(JSON.stringify(toolDefinitions(websiteTools, platform), null, 2))

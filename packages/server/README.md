# @melony/server

Runs a hosted agent behind your own server. See the [repo README](../../README.md) for the overview.

```ts
import { createMelony, defineTool, MemorySessionStore } from "@melony/server"
```

## `createMelony(options)`

| Option | |
| --- | --- |
| `platform` | `"anthropic"` (supported) or `"openai"` (next step) |
| `agentId`, `apiKey` | Your agent and key on the platform. The key stays on the server. |
| `environmentId` | Anthropic: required. The environment sessions run in. |
| `vaultId` | Optional. Passed when a session is created. |
| `user(req)` | Your auth. Return `{ id, ... }` or `null` (401). |
| `tools` | Custom tools from `defineTool`. |
| `sessions` | A `SessionStore`. Defaults to `MemorySessionStore` (dev only: lost on restart, one instance). |
| `expose` | `{ tools?: boolean, reasoning?: boolean }`. Both off: the browser gets replies only. |
| `log` | `(label, detail) => void`. Defaults to `console.error` with credential redaction. |

Returns `{ handler(), toolDefinitions() }`. `handler()` is a standard `(Request) => Promise<Response>`.

## `defineTool({ name, description, input, run })`

`input` is a zod schema. `run(input, { user, sessionId, signal })` may return a string or any JSON value. Throwing sends an error result to the agent; it never crashes the turn. Add the same tool to your agent on the platform (`toolDefinitions(tools)` prints it).

## How the tool loop works (Claude Managed Agents)

1. The SDK opens the session's event stream, then sends the user's message.
2. When the agent calls a custom tool, the server's permission decision says what to do: `allow` runs it now; `ask` is denied for now (approvals come later); `deny` is closed by the platform; no decision waits until an idle event lists the call.
3. The tool's input is validated, `run` is called with your user, and the result goes back as `user.custom_tool_result`. Calls run side by side.
4. The stream continues until the turn ends.

Sessions are created without async tools, so each turn ends with a clear idle. Built-in and MCP tool calls that wait for approval are denied too.

## Session stores

Implement `SessionStore` (`create`, `get`, `listByUser`, `update`) over a database you own. It holds IDs, a title and a preview, never messages.

# Melony SDK

Put the agent you built on Claude Managed Agents or the OpenAI Agents API inside your own app. The SDK runs on **your** server: it holds the platform key, streams the agent to a React chat, and runs your custom tools in your own process with your own signed-in user. No MCP server to deploy, no Melony service in between.

Read [CONSTITUTION.md](./CONSTITUTION.md) before changing the API, UI or data model.

## How it works

```
browser ── <MelonyChat endpoint="/api/assistant" />
   │  fetch + SSE (replies only)
   ▼
your server ── melony.handler()
   │  auth(req) → your auth decides who is asking
   │  custom tool calls → run(input, { user }) in this process
   ▼
platform ── your agent, your sessions, your key, your bill
```

- **One key, server-side.** The browser never sees it.
- **Identity from your auth.** Every tool call gets the user your `auth(req)` returned. The model cannot pick a different one.
- **Your tools, your process.** `defineTool` with a zod schema; the SDK validates input, runs it, returns the result and continues the stream.
- **Each user sees only their own chats.** A small session index (session → user) in a store you own.
- **Replies only, by default.** Tool calls, tool results and reasoning stay on the server unless you opt in.

## Packages

| Package | What it is |
| --- | --- |
| [`@melony/server`](packages/server) | `createMelony` with your auth or `visitors()`, `defineTool`, the fetch handler |
| [`@melony/react`](packages/react) | `<MelonyChat />` and the headless `useChat()` hook |
| [`@melony/widget`](packages/widget) | The chat widget: a script tag your own server serves, for visitors or signed-in users |
| [`@melony/firestore`](packages/firestore) | Firestore session and usage stores, for Cloud Run |
| [`@melony/core`](packages/core) | Shared event, message and tool types |

Deploy an agent to your own Google Cloud project with [templates/cloud-run](templates/cloud-run): one agent per service, for signed-in users or for anonymous website visitors, both through the same widget.

## Quick start

```bash
npm install @melony/server @melony/react zod
```

```ts
// server
import { createMelony, defineTool } from "@melony/server"
import { z } from "zod"

const melony = createMelony({
  platform: "anthropic",
  agentId: process.env.ANTHROPIC_AGENT_ID!,
  apiKey: process.env.ANTHROPIC_API_KEY!,
  environmentId: process.env.ANTHROPIC_ENVIRONMENT_ID!,
  auth: async (req) => {
    const session = await getSession(req) // your auth
    return session ? { id: session.userId } : null
  },
  tools: [
    defineTool({
      name: "list_my_orders",
      description: "List the signed-in customer's orders.",
      input: z.object({}),
      run: (_input, { user }) => db.orders.findMany({ where: { userId: user.id } }),
    }),
  ],
})

// Any Fetch API server. Hono shown:
app.all("/api/assistant/*", (c) => melony.handler()(c.req.raw))
```

```tsx
// browser
import { MelonyChat } from "@melony/react"
import "@melony/react/styles.css"

<MelonyChat endpoint="/api/assistant" title="Order assistant" />
```

For the OpenAI Agents API, pass `platform: "openai"`, `agentId: process.env.OPENAI_AGENT_ID!` and `apiKey: process.env.OPENAI_API_KEY!` instead (no environment ID; `useHostedEnvironment: true` runs sessions in an OpenAI-hosted sandbox and is required for a vault).

Then add each custom tool to the agent on the platform, so the model can call it. `melony.toolDefinitions()` prints the JSON in that platform's shape (`custom` tools for Claude, `function` tools for OpenAI) to paste into the agent config. Melony never edits your agent.

## Routes

The handler matches on the path's end, so it works under any prefix.

| Route | What it does |
| --- | --- |
| `POST …/sessions` `{ message }` | Create a session and stream the first turn (SSE) |
| `POST …/sessions/:id/messages` `{ message }` | Continue one of your sessions (SSE) |
| `POST …/sessions/:id/cancel` | Interrupt the running turn |
| `GET …/sessions` | List your sessions |
| `GET …/sessions/:id` | Read one of your sessions |

No user → `401`. Someone else's session → `404`.

## Develop

```bash
pnpm install
pnpm build
pnpm test
pnpm lint
```

Run the example against a real agent: see [examples/basic](examples/basic).

## Release

All `@melony/*` packages always release together at one version (a Changesets fixed group).

1. With each change to a package, run `pnpm changeset` and commit the file it writes.
2. To release, run `pnpm release` on an up-to-date `main` while signed in to npm (`npm login`). [The script](scripts/release.sh) applies the changesets, builds, lints and tests, commits `Release vX.Y.Z`, publishes every package (npm asks you to confirm in the browser), tags and pushes.

If a publish fails halfway, run `pnpm release` again: it skips versions already on npm.

[The CI workflow](.github/workflows/ci.yml) only builds, lints and tests. It does not publish.

## License

MIT

## Status

- Claude Managed Agents: supported.
- OpenAI Agents API: supported.
- Approvals (`needsApproval`): later. Until then, calls that wait for approval are denied on both platforms.
- Session outputs (files the agent saves): not in the SDK yet.
- Website visitors (`visitors()` + `@melony/widget`): supported.
- Signed-in users in the widget (`getToken` or `data-token-url`): supported.
- Firestore stores and the Cloud Run template: supported. The real deploy has not been run end to end yet.
- Postgres store: not yet. The `SessionStore` and `UsageStore` interfaces are small, so it is a short package when a customer needs it.
- Next.js: out of scope for now. The handler is a plain fetch handler, so a route handler can call it, but it is not tested there.

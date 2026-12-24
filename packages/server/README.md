# @melony/server

Runs a hosted agent behind your own server. See the [repo README](../../README.md) for the overview.

```ts
import { createMelony, defineTool, MemorySessionStore, visitors } from "@melony/server"
```

## `createMelony(options)`

| Option | |
| --- | --- |
| `platform` | `"anthropic"` or `"openai"` |
| `agentId`, `apiKey` | Your agent and key on the platform. The key stays on the server. |
| `environmentId` | Anthropic: required. The environment sessions run in. |
| `vaultId` | Optional. Passed when a session is created. On OpenAI, only with `useHostedEnvironment`. |
| `useHostedEnvironment` | OpenAI: run sessions in an OpenAI-hosted sandbox (`environment: { type: "openai_hosted" }`). Off by default. |
| `auth` | Who is asking. Your own auth as `(req) => { id, ... } \| null` (null answers 401), or `visitors({...})` for anonymous website visitors. |
| `tools` | Custom tools from `defineTool`: a list, or `(user) => Tool[]`. See [Different users](#different-users). |
| `instructions` | `(user) => string`. Instructions for a user's new chats, in place of the agent's own. Off by default. See [Different users](#different-users). |
| `sessions` | A `SessionStore`. Defaults to `MemorySessionStore` (dev only: lost on restart, one instance). |
| `expose` | `{ tools?: boolean, reasoning?: boolean }`. Both off: the browser gets replies only. Ignored for visitors. |
| `attachments` | `true` or `{ types?, maxBytes?, store? }`. Lets signed-in users attach files. Off by default; not allowed with `visitors()`. See [Attachments](#attachments). |
| `starters` | `string[]` or `(user, { lang }) => string[]`. Messages an empty chat offers as buttons. Off by default. See [Starters](#starters). |
| `log` | `(label, detail) => void`. Defaults to `console.error` with credential redaction. |

Returns `{ handler(), toolDefinitions() }`. `handler()` is a standard `(Request) => Promise<Response>`; mount it at `/api/assistant/*`. `toolDefinitions()` prints your tools in this platform's shape.

### Signed-in users

```ts
createMelony({
  ...agent,
  // Verify the Bearer token from your login (Firebase ID token, or a JWT your server signed).
  auth: async (request) => verifyToken(request.headers.get("authorization")),
  tools,
})
```

The [widget](../widget) sends the token from `window.MelonyChat.getToken` or `data-token-url`; `<MelonyChat>` from `headers`.

For more than an identity check, `auth` also takes an object: `{ user, handle?, beforeMessage?, anonymous? }`. `handle(request, next)` wraps every request (CORS, extra routes); `beforeMessage` may refuse a message with a Response; `anonymous: true` forces replies only. `visitors()` is built this way.

### Different users

By default every chat runs with the agent's own instructions and tools. When kinds of signed-in users need different ones, choose them in your code:

```ts
createMelony({
  ...agent,
  auth,
  instructions: (user) => [base, user.role === "staff" ? staffPart : customerPart].join("\n\n"),
  tools: (user) => (user.role === "staff" ? staffTools : customerTools),
})
```

The choice comes from the user your `auth` returned, so nobody can ask for another kind. A customer's chat never receives the staff instructions or tools, so it cannot reveal them.

- **They replace the agent's own, for that chat only.** The agent on the platform never changes. `instructions` replaces its whole prompt. `tools` as a function replaces its whole tool list, built-in and MCP tools included, and there is nothing to add on the platform. `tools` as a list works as before.
- **A chat keeps the instructions and tool list it started with.** Changes reach new chats. Which tools may *run* is checked again on every message, so a user who lost a tool cannot use it in an old chat.
- **Before a user changes kind**, or when you first turn this on, remember that their old chats keep the old instructions. Use a separate `sessions` store if those must not be continued.
- **If a function throws**, or `instructions` returns no text, the error is logged and the chat does not start. It never falls back to the agent's own.

These are not a substitute for access checks: tools must still scope every read and write to the user. Anonymous website visitors still get [a separate agent](#visitorsoptions-anonymous-website-visitors).

### Starters

A few example questions help people see what the agent is for. `starters` puts them in an empty chat as buttons; picking one sends it as the user's message.

```ts
createMelony({
  ...agent,
  auth,
  // One list for everyone, or a function of who is asking. `lang` is the page's <html lang>.
  starters: (user, { lang }) =>
    user.role === "admin" ? ["How many orders came in today?"] : ["Where is my order?"],
})
```

Three or four short ones are enough. They reach every browser that may chat, so write them as copy for users, and offer only what this user's tools can answer. A picked starter counts toward daily caps like any message; loading them doesn't. If the function throws, the error is logged and the chat shows none.

## `defineTool({ name, description, label?, widget?, input, run })`

`input` is a zod schema. `run(input, { user, sessionId, signal })` may return a string or any JSON value. Throwing sends an error result to the agent; it never crashes the turn. Add the same tool to your agent on the platform (`toolDefinitions(tools, platform)` prints it), unless `tools` is a function.

`label` is optional text for end users, such as `"Checking your orders"`. The chat shows it beside the thinking dots while the tool runs, so a slow tool doesn't look stuck. It is sent to every browser, visitors included, whatever `expose` says, so write it as copy: no internal names. The tool's name, input and result stay hidden unless `expose.tools` is on. Without a running label, the chat says "Thinking" while the platform reports the model is reasoning and "Working" otherwise; only that state is sent, never the reasoning.

`widget` puts the tool's result in the chat, drawn by your own component of that name (`widgets` in [@melony/react](../react)). When the tool succeeds, the browser gets `{ name, data }`: `data` is the result as the agent got it, parsed from JSON. Nothing else about the call is sent. A reopened chat draws it again from the result the platform kept, so Melony stores nothing new. The result reaches every browser, visitors included, whatever `expose` says, so return only what the user may see.

```ts
defineTool({
  name: "show_order",
  description: "Shows one of the user's orders as a card.",
  widget: "order",
  input: z.object({ orderId: z.string() }),
  run: ({ orderId }, { user }) => orders.get(user.id, orderId),
})
```

Suggested replies are a widget too: a tool whose input is the options (say, at most 3 strings), which returns them, and a component that shows them as buttons while it is `latest`. Tell the agent when to call it in its instructions on the platform. Each call costs one more model step in the turn.

## How the tool loop works (Claude Managed Agents)

1. The SDK opens the session's event stream, then sends the user's message.
2. When the agent calls a custom tool, the server's permission decision says what to do: `allow` runs it now; `ask` is denied for now (approvals come later); `deny` is closed by the platform; no decision waits until an idle event lists the call.
3. The tool's input is validated, `run` is called with your user, and the result goes back as `user.custom_tool_result`. Calls run side by side.
4. The stream continues until the turn ends.

Sessions are created without async tools, so each turn ends with a clear idle. Built-in and MCP tool calls that wait for approval are denied too.

## How the tool loop works (OpenAI Agents API)

1. The SDK opens the session's event stream, then sends the user's message.
2. When the session emits `agent.session.requires_action`, each `function_call` action runs once: arguments are parsed and validated, `run` is called with your user, and the result goes back as `agent.session.input.tool_result` with the call's `call_id` and `turn_id`.
3. MCP approval requests are denied, and computer-use requests are cancelled or denied, until approvals land.
4. The stream continues until the root turn completes.

## Attachments

With `attachments: true`, a message may carry up to 5 files of up to 5 MB each (`maxBytes` changes the cap). The server checks each file's type, size and encoding, then sends it to the platform inside the message. Melony never stores files; they live in the session on your platform account.

| Platform | Types (`ATTACHMENT_TYPES[platform]`) |
| --- | --- |
| Anthropic | PNG, JPEG, GIF, WebP, PDF, and text (TXT, CSV, Markdown, JSON) |
| OpenAI | PNG, JPEG, GIF, WebP, and text. OpenAI agent sessions do not read PDFs. |

Text files reach the model as text. Narrow the list with `types`; a type the platform cannot take is an error at startup, unless `store` keeps it.

### Keeping files in your own storage

Some files are for your tools to process, not for the model to read: a spreadsheet of invoice lines, a large CSV. Sending those to the model costs tokens on every later turn and leaves the numbers to the model. Use `store` to keep them in your own storage instead:

```ts
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

createMelony({
  ...agent,
  auth,
  tools,
  attachments: {
    types: [XLSX, ...ATTACHMENT_TYPES.anthropic],
    maxBytes: 10 * 1024 * 1024,
    // Runs in your server with the signed-in user, before the message is sent.
    store: async (file, { user }) => {
      if (file.mediaType !== XLSX) return undefined // send it to the model as usual
      const id = crypto.randomUUID()
      await bucket.file(`inbox/${user.id}/${id}.xlsx`).save(file.bytes)
      return id
    },
  },
})
```

For each file, `store` gets `{ name, mediaType, bytes }` and returns either a reference or `undefined`:

- **A reference** (a string your tools understand): the file is not sent to the platform. The agent gets `<attachment name="…" type="…" ref="…"/>` in its place and passes the reference to your tools. Tell the agent so in its instructions on the platform.
- **`undefined`**: the file goes to the model as usual, so it must be a type the platform reads.

The user sees the file in the chat either way, in history too; the reference never reaches the browser. If `store` throws, the user is told the file could not be saved, the error is logged, and nothing is sent.

Treat the reference like any other model input: anyone can type a note like that into a message. Your tools must check that the file exists and belongs to the signed-in user before reading it. Keeping each user's files under their own prefix makes that easy. Files you keep are yours to clean up, for example with a lifecycle rule on the bucket. The file travels to your server inside the chat request, base64-encoded, so keep `maxBytes` well under your host's request limit (32 MB on Cloud Run).

## Session stores

Implement `SessionStore` (`create`, `get`, `listByUser`, `update`) over a database you own. It holds IDs, a title and a preview, never messages.

`@melony/firestore` has Firestore stores for Cloud Run and other multi-instance servers.

## `visitors(options)`: anonymous website visitors

Pass it as `auth` for anonymous visitors on your website, through the [`@melony/widget`](../widget) script tag. Use a **separate agent** with only tools a stranger may use: anything it can do, any visitor can ask it to do. Tools get `{ user: { id: "visitor:…", visitor: true } }`.

```ts
import { createMelony, visitors } from "@melony/server"

const site = createMelony({
  platform: "anthropic",
  agentId: process.env.AGENT_ID!,
  apiKey: process.env.ANTHROPIC_API_KEY!,
  environmentId: process.env.ANTHROPIC_ENVIRONMENT_ID!,
  auth: visitors({
    origins: ["https://www.example.com"],
    secret: process.env.VISITOR_TOKEN_SECRET!, // 32+ random characters, from a secret store
    usage, // a UsageStore shared by all instances, e.g. firestoreUsageStore(db)
  }),
  tools: [openingHours],
  sessions,
})

app.all("/api/assistant/*", (c) => site.handler()(c.req.raw))
```

| Option | |
| --- | --- |
| `origins` | Website origins allowed to use the chat. Others get a 403 and no CORS headers. |
| `secret` | Signs visitor tokens (HMAC-SHA256). At least 32 characters. |
| `limits` | `{ perVisitor, perIp, perAgent }` messages per UTC day. Defaults 30, 60, 300. |
| `usage` | Where the daily counters live. Defaults to in-memory (one instance only). |
| `clientIp` | How to read the caller's IP. Defaults to the last `X-Forwarded-For` entry, as Cloud Run sets it. Behind a load balancer, return the entry it appends. |

Adds one route under the mount path: `POST …/token`, a new anonymous visitor token for the calling origin. The session routes are authorized by `Authorization: Bearer <token>`.

What visitors get:

- **Replies only.** Tool calls, tool results and reasoning are stripped on the server, always.
- **Their own chats only.** A token is bound to the origin it was issued on; another visitor's chat is a 404. Removing an origin stops its tokens at once.
- **Daily caps** per visitor, per IP (stored only as a keyed hash) and for the whole agent. A refused message never reaches the agent.
- **Nothing stored about them** beyond their session list and the counters.

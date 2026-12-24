# Melony SDK Constitution

The Melony SDK lets a business put an agent it already built on a hosted agent platform (the **OpenAI Agents API** or **Anthropic's Claude Managed Agents**) inside its own app. It runs on the **customer's server**: it holds the platform API key, proxies the agent, runs the customer's custom tools in the customer's own process with the customer's own signed-in user, and pairs with a calm React chat UI. It is a connector, not an agent builder. Do not rebuild agent authoring, prompt IDEs, tool registries or evals. The platform owns the agent's definition.

## Who this is for

- **Melony is an AI agency** ([melony.agency](https://melony.agency)). It designs, builds and runs AI agents for businesses. The SDK is how the agency puts a customer's agent inside the customer's own product, next to the customer's own data and users. The agency's beliefs live in `melony-agency/PHILOSOPHY.md`, its look and voice in `melony-agency/BRAND.md`. This constitution applies them to the SDK. If the two disagree, stop and ask Dato.
- **A typical customer project** is one assistant inside one app: an in-app agent that answers questions and takes actions for the app's signed-in users, using tools that call the app's own systems. A public agent (`visitors()`) and an internal agent are always separate agents with separate keys and tools. Signed-in users of different kinds may share one agent only when the customer's server gives each chat its own instructions and tools (see **Per-user instructions and tools**), never through one prompt or tool list with modes.
- **The customer owns everything.** The platform account, the API key, the agent, its sessions and data, the server the SDK runs on, its tools and the bill are the customer's from day one. The agency only builds and operates them on the customer's behalf. Design every feature so the customer can run it alone. Never design one that assumes the agency stays involved.
- **No lock-in.** A customer must be able to stop working with the agency and keep running their agent: with this SDK in their own code, with a fork of it, or without Melony at all. That means no licence checks, no phone-home, no Melony-hosted service in the request path, no agency analytics or telemetry, and no data format only Melony can read. Conversations live on the customer's platform account, so leaving Melony loses nothing. **After handover nothing calls Melony:** the server, the store, the secrets and the website widget all run and are served from the customer's own project and domains, and no code, script tag or setting points at a Melony domain.
- **Customer data stays in the customer's accounts.** The SDK sends nothing anywhere except to the customer's own platform account. It stores only what it needs to work: the session index (which session belongs to which user), in a store the customer chooses and owns. Never pool, compare or reuse one customer's data, sessions or usage for another customer, for marketing, or for training.
- **People approve what matters.** An agent must not spend money, change a customer's account or do anything irreversible without a person's approval. Until the SDK has an approval step, calls that wait for approval are denied, and tools that act irreversibly should be designed as "the agent drafts, a person confirms" in the customer's own app. When approvals land, they are shown to the signed-in user and checked on the server, never trusted from the browser.
- **Honest by default.** The SDK never invents numbers and never hides what it costs: the customer pays the platform directly and sees that bill.

## Product

- **One job:** make a platform-built agent usable inside the customer's own app, as the customer's own signed-in user.
- **Connect, do not author.** The customer passes **platform**, **agent ID** and **API key** (and, for Anthropic, the **environment ID**) to `createMelony`. The platform is chosen in code and never inferred.
- **Never ask for or override model, permission policies, base-URL defaults or environment configuration.** Those live on the platform. The SDK does not copy or override them. Instructions and custom tools live there too, with the one exception below.
- **Per-user instructions and tools.** By default a chat runs with the agent's own instructions and tools. The customer's code may instead give a new chat its instructions, its custom tools or both, chosen from the user its `auth` returned, never from anything the browser or the model sent. The SDK passes them once, through the platform's own session settings, and never edits, stores or logs them. They are text and code in the customer's repository: no prompt editor, templates or registry in the SDK. A user's current tools are checked again on every call.
- **Named session settings.** Both platforms accept a few settings when a session is created, and the SDK creates those sessions: the Anthropic **environment ID** (required, ID only) and an optional **vault ID** (ID only, never credential values) on either platform. The SDK never creates, edits or configures environments or vaults; it only references existing ones by ID.
- **Two platforms, no more.** Exactly the OpenAI Agents API and Anthropic Claude Managed Agents: hosted agent platforms where the platform owns the agent. Never add self-hosted frameworks, generic model connectors or custom URLs, and no "coming soon" entries. Adding a third platform requires amending this constitution.

## Tools

- **The SDK runs the customer's custom tools in the customer's own process.** This is the SDK's reason to exist: an in-app agent can act on the customer's systems as the signed-in user, without the customer deploying an MCP server. A tool is a name, a description, an input schema and a `run(input, { user })` function in the customer's code.
- **Identity comes from the customer's auth, never from the model.** Every tool call receives the user the customer's `auth(request)` function returned for that request. The model cannot choose, change or impersonate the user. Tools must scope every read and write to that user, exactly like any other endpoint in the customer's app.
- **Input is validated before a tool runs.** Invalid input, unknown tools and thrown errors become error results for the agent. They never crash the server or reach the browser.
- **Tool definitions live on the platform too.** The agent must declare each custom tool for the model to call it. The SDK prints the definitions (`toolDefinitions()`) for the customer to add to their agent; it never edits the agent itself. Tools chosen per user are declared on each new chat instead.
- **Built-in and MCP tools stay on the platform.** The SDK does not sit in the path of platform-run tools. It runs only custom tools whose calls the platform hands back.

## Sessions

- **The user is the tenant.** Neither platform has per-user session tenancy, so the SDK keeps one index: session ID → user ID, plus a title and preview for the history list. That index is not the conversation; messages stay on the platform and are read from it.
- Each user sees and continues only their own sessions. Another user's session is answered with a 404, never a 403, on every route.
- The default store is in memory, for development. Production uses a store the customer owns (for example Firestore in their own Google Cloud project, through `@melony/firestore`). No Melony-hosted store, ever. Store adapters ship as their own packages, so `@melony/server` stays small and depends on no database client.

## Website visitors

- **One SDK, two kinds of caller.** There is one handler (`createMelony`) and one widget. The only difference between signed-in users and **anonymous visitors** is `auth`: the customer's own auth, or `visitors(...)`. Visitor chat is off unless the customer sets it up, and it is configured in the customer's code or environment, never in a Melony service.
- **The widget gets signed-in users' tokens from the customer's login** (`getToken` or a `data-token-url` on the customer's own site), never from Melony. Those tokens stay in memory, never in browser storage.
- **A separate agent.** The website chat uses its own agent, with only the tools strangers may use. The agent's tools are the security boundary: anything it can do, any visitor can ask it to do. The Cloud Run template runs one agent for one kind of caller per service, so a customer who needs both deploys it twice, and the docs say why.
- **Visitors are not users.** They get a signed, anonymous visitor token (HMAC, secret from the customer's secret manager), bound to the website origin it was issued for. They see only their own sessions, and their tools receive an anonymous visitor, never a user. No visitor profile is stored: no names, emails or raw IP addresses. IP addresses are kept only as keyed hashes in daily counters.
- **Allowed origins only.** The chat answers only the website origins the customer lists, with CORS for exactly those. Removing an origin stops its visitors at once.
- **Replies only, always.** Tool calls, tool results and reasoning are stripped on the server for visitors. Unlike signed-in mode, this cannot be turned on. A custom tool's own `label` and `widget`, and whether the agent is thinking or working, still show, as below.
- **The customer pays, so public traffic is capped on the server:** per visitor, per IP and for the whole agent, per UTC day, with defaults that are safe for a small business.
- **A chat window, not a support desk:** no human hand-off, inbox, lead forms or analytics in the SDK.

## What the browser sees

- **Replies only, by default.** Tool calls, tool results and reasoning summaries are stripped on the server before anything reaches the browser, except the results of widget tools, as below. The customer may opt in to showing tools or reasoning in their own app (`expose`).
- **A running tool may say what it is doing.** While a custom tool runs, the browser may see that tool's `label`: fixed text the customer wrote for end users, such as "Checking your orders". Never its name, input or result, and never text the model or the tool produced. Otherwise the browser may see a fixed word for the agent's state: "Thinking" while the platform reports the model is reasoning, "Working" the rest of the turn. The state only, never the reasoning itself.
- **A tool may show its result as a widget.** A custom tool the customer marks with a `widget` sends its successful result to the browser, to be drawn by the customer's own component in their own app. The customer chose that tool and wrote what it returns. Nothing else about the call is sent: never its name, input, errors, or any other tool's result. It reaches visitors too, so a widget tool returns only what the caller may see. A reopened chat draws it again from the result the platform kept; the SDK stores nothing for it.
- Error messages shown to users are written for users. Platform error details and anything that looks like a credential are logged on the server, redacted, never sent to the browser.

## Secrets

- **One API key per agent**, held server-side by the customer. The customer pays. Never a key per end user.
- Keys live **on the customer's server only**: never in the browser, never in an SSE payload, never in a JSON response, never in logs. Production keys belong in a secret manager the customer owns.
- The SDK sets the platform base URL explicitly, so stray environment variables cannot redirect the key.
- Vault credential values remain on the platform. The SDK may reference a vault ID, but never requests, persists, logs or proxies vault secrets.

## Simplicity

- A standard fetch handler `(Request) => Promise<Response>` is the integration surface, so it mounts in any server that speaks the Fetch API. Framework-specific adapters come only when a customer needs one.
- The React package is calm and small: a chat, a history list and a composer. No analytics, no lead forms, no hand-off inbox. The widget reuses it inside a shadow root, so the host page and the chat never share styles.
- **The default deployment is the customer's own Cloud Run** (`templates/cloud-run`): config from environment, secrets from Secret Manager, a least-privilege runtime identity, and deploys through Workload Identity Federation with no JSON keys.
- When two designs both work, pick the smaller one.

## How to apply this

Before proposing API, UI or data-model changes, **read this file**. If a change would violate it, stop. Amend the constitution deliberately, with Dato's agreement. Do not drift by accumulating exceptions in code.

Future agents and prompts should treat this as binding product law, not background flavor.

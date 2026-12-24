# Melony on Cloud Run

Your AI agent, inside your product or on your website, running entirely in **your own** Google Cloud (Firebase) project. Each service runs **one agent for one kind of caller**, set by `MELONY_AUTH`:

- **`users`**: your signed-in users, through your auth ([`src/auth.ts`](src/auth.ts)). Tools run as that user.
- **`visitors`**: anonymous visitors on your website, capped per day.

Both use the same widget (one `<script>` tag) and the same API. Need both? Deploy this template twice: two agents, two keys, two services (see [Users and visitors](#users-and-visitors)). Anything a visitor agent can do, any stranger can ask it to do, so the two never share an agent.

You own the project, the code, the API key, the data and the bill. After handover nothing calls Melony: no Melony servers, domains or accounts are involved.

```
your site ── <script src="https://chat.example.com/embed/v1.js">
   (or <MelonyChat endpoint=".../api/assistant"> in your React app)
                                      │
                                      ▼
                 Cloud Run (this server, your project)
                 ├─ /embed/v1.js       the widget
                 ├─ /api/assistant/*   users: your auth · visitors: anonymous, capped
                 ├─ Firestore        which chat belongs to whom, daily caps
                 └─ Secret Manager   the API key, the visitor-token secret
                                      │
                 Claude Managed Agents or OpenAI Agents API
                 (your account; messages live there)
```

## What it costs

- **Hosting**: usually inside Google Cloud's free tiers at small traffic. Cloud Run scales to zero, and Firestore, Secret Manager and Artifact Registry have free monthly allowances. Check current pricing at [cloud.google.com/run/pricing](https://cloud.google.com/run/pricing) and [firebase.google.com/pricing](https://firebase.google.com/pricing).
- **The model**: billed by Anthropic or OpenAI to **your** account, per use. Visitor chat is capped per visitor, per IP and per day (see [Visitor limits](#visitor-limits)), so strangers can't run up the bill.
- The Blaze (pay-as-you-go) plan is required for Cloud Run. Set a [budget alert](https://cloud.google.com/billing/docs/how-to/budgets) on the project.

## From zero to a live URL

### 1. Project and access (~10 minutes)

1. Create a Firebase project at [console.firebase.google.com](https://console.firebase.google.com), or use an existing one. It is also a Google Cloud project.
2. Upgrade it to the **Blaze** plan (Project settings → Usage and billing).
3. If Melony is setting it up for you, add our account as **Editor** in [IAM](https://console.cloud.google.com/iam-admin/iam). Remove it after handover.
4. Create the agent:
   - **Claude**: in the [Claude Console](https://console.anthropic.com), an environment and the agent. Create an API key.
   - **OpenAI**: at [platform.openai.com/agents](https://platform.openai.com/agents), the agent. Create an API key.

### 2. Get this code into your own GitHub repository

Copy this folder to the root of a new repository (the deploy workflow must be at `.github/workflows/deploy.yml` of that repository), then:

```bash
npm install
cp .env.example .env   # local settings
npm run tools          # tool definitions to add to your agent
```

Add the printed tools to the agent on the platform. Melony never edits your agents.

### 3. Set up the Google Cloud project (once)

With [gcloud](https://cloud.google.com/sdk/docs/install) signed in as an owner of the project:

```bash
PROJECT_ID=your-project REGION=europe-west1 GITHUB_REPO=you/your-repo MELONY_PLATFORM=anthropic ./scripts/setup.sh
```

It enables the APIs, creates Firestore (native mode), asks for the API key and stores it in Secret Manager with a generated visitor-token secret, creates a least-privilege runtime identity, and connects GitHub Actions through Workload Identity Federation (no JSON keys). It prints six repository variables: add them in GitHub → Settings → Secrets and variables → Actions → **Variables**.

### 4. Configure and deploy

Fill in `env.yaml`: `MELONY_AUTH`, `AGENT_ID` and `ORIGINS` (the sites the chat may run on; for users, only needed if your site is on another domain than the service). No secrets go there. Push to `main`: the **Deploy** workflow builds the image and deploys it. The run ends with the live URL.

### 5. Put it on your site or in your app

Before `</body>`:

```html
<script src="https://YOUR-SERVICE-URL/embed/v1.js" data-title="Ask us" async></script>
```

Options: `data-title`, `data-subtitle`, `data-avatar` (your logo's URL), `data-theme` (light, dark, system), `data-position` (right, left), `data-color`. For visitors it only works on origins listed in `ORIGINS`.

**Signed-in users** also give the widget a token from your login, one of two ways:

```html
<!-- Firebase Auth, or any login with a token in the browser -->
<script>window.MelonyChat = { getToken: () => auth.currentUser.getIdToken() }</script>
<script src="https://YOUR-SERVICE-URL/embed/v1.js" async></script>

<!-- A login with cookies: a route on your own site answers POST with { token } -->
<script src="https://YOUR-SERVICE-URL/embed/v1.js" data-token-url="/api/assistant-token" async></script>
```

The token goes to this service as `Authorization: Bearer`, and [`src/auth.ts`](src/auth.ts) checks it. With `data-token-url`, your route checks your own session and signs a short-lived JWT (a few minutes) with the user's ID and whatever your tools need; `src/auth.ts` verifies it with the shared secret.

To show example questions in an empty chat, pass `starters` to `createMelony` in [`src/index.ts`](src/index.ts): a list, or a function of the user and the page's language.

Or in your own React app:

```tsx
import { MelonyChat } from "@melony/react"
import "@melony/react/styles.css"

<MelonyChat
  endpoint="https://YOUR-SERVICE-URL/api/assistant"
  headers={async () => ({ authorization: `Bearer ${await auth.currentUser!.getIdToken()}` })}
  credentials="omit"
/>
```

## Your auth

Users only. [`src/auth.ts`](src/auth.ts) is the one place that decides who a signed-in user is. By default it verifies a **Firebase Auth** ID token from the same project. Using other auth? Replace that function: verify the JWT your server signed, and return `{ id, ... }`. Tools receive that user, and nothing the model says can change it.

## Your tools

[`src/tools.ts`](src/tools.ts) holds the agent's tools. They run in this server with its access. For users, `user` is what `src/auth.ts` returned: scope every lookup to it. For visitors, `user` is anonymous: keep tools to public information.

## Visitor limits

Visitors only. They get a signed, anonymous token. They see only their own chats, and only the agent's replies: tool calls, tool results and reasoning are removed on the server. Nothing about them is stored except their session list and keyed-hash daily counters.

| Setting | Default | Per UTC day |
| --- | --- | --- |
| `VISITOR_DAILY_LIMIT` | 30 | messages per visitor |
| `IP_DAILY_LIMIT` | 60 | messages per IP address (stored only as a keyed hash) |
| `WEBSITE_DAILY_LIMIT` | 300 | messages from all visitors together |

Removing an origin from `ORIGINS` stops chats from that site immediately.

## Users and visitors

A customer who needs a public website chat and an assistant for signed-in users gets two deployments of this template: two agents on the platform, two API keys, and two repositories, each deployed to its own Firebase project. Put the users one in the project whose Firebase Auth signs your users in. `scripts/setup.sh` names its secrets and identities once per project, so two services in one project would share a key.

## Custom domain

Point `chat.example.com` at the service:

- **Cloud Run domain mapping** (simplest, in [supported regions](https://cloud.google.com/run/docs/mapping-custom-domains)): `gcloud beta run domain-mappings create --service melony --domain chat.example.com --region REGION`, then add the DNS records it prints.
- **Global external Application Load Balancer** with a serverless NEG, in any region (more setup; needed for Cloud Armor).

Then use `https://chat.example.com/embed/v1.js` in the script tag. Replies stream, so prefer these over a Firebase Hosting rewrite, which may buffer the stream.

## Run it locally

```bash
cp .env.example .env    # add a key and agent IDs; SESSION_STORE=memory needs no Google Cloud
npm run dev             # http://localhost:8080/health
```

To use Firestore locally, run the emulator on another port than the server (`firebase emulators:start --only firestore` with `"port": 8085` in `firebase.json`; it needs Java 21), then set `SESSION_STORE=firestore`, `FIRESTORE_EMULATOR_HOST=localhost:8085` and `GCLOUD_PROJECT=demo-melony`.

With `MELONY_AUTH=users`, `DEV_USER=alice` signs every request in as alice locally. It is ignored on Cloud Run.

## Upgrades

[`renovate.json`](renovate.json) opens one pull request when new `@melony/*` versions are out. Merge it and the deploy workflow ships it. Enable the [Renovate app](https://github.com/apps/renovate) on the repository to use it.

## Troubleshooting

- **The service URL answers 403 for everyone**: an organization policy may block public services. Ask your Google Cloud admin to allow it for this project.
- **The widget says "Sign in to chat"**: `getToken` or `data-token-url` gave no token, or `src/auth.ts` refused it.
- **The widget says "This chat isn’t enabled on this website"**: add the page's exact origin (scheme, host and port) to `ORIGINS` and redeploy.
- **A config error on start**: a setting in `env.yaml` or a secret is missing. The log line names it.

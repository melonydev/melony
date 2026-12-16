# Melony on Cloud Run

Your AI agent, inside your product or on your website, running entirely in **your own** Google Cloud (Firebase) project. Each service runs **one agent in one mode**, set by `MELONY_MODE`:

- **`app`**: an assistant for your app's signed-in users. Tools run as that user.
- **`website`**: a chat for anonymous visitors, through one `<script>` tag.

Need both? Deploy this template twice: two agents, two keys, two services (see [Both modes](#both-modes)). Anything a website agent can do, any stranger can ask it to do, so the two never share an agent.

You own the project, the code, the API key, the data and the bill. After handover nothing calls Melony: no Melony servers, domains or accounts are involved.

```
your website ── <script src="https://chat.example.com/embed/v1.js">   (MELONY_MODE=website)
   or your app ── <MelonyChat endpoint=".../api/assistant">           (MELONY_MODE=app)
                                      │
                                      ▼
                 Cloud Run (this server, your project)
                 ├─ /api/site/* + /embed/v1.js   website: anonymous, capped
                 │  or /api/assistant/*          app: signed-in users (your auth)
                 ├─ Firestore        which chat belongs to whom, daily caps
                 └─ Secret Manager   the API key, the visitor-token secret
                                      │
                 Claude Managed Agents or OpenAI Agents API
                 (your account; messages live there)
```

## What it costs

- **Hosting**: usually inside Google Cloud's free tiers at small traffic. Cloud Run scales to zero, and Firestore, Secret Manager and Artifact Registry have free monthly allowances. Check current pricing at [cloud.google.com/run/pricing](https://cloud.google.com/run/pricing) and [firebase.google.com/pricing](https://firebase.google.com/pricing).
- **The model**: billed by Anthropic or OpenAI to **your** account, per use. Website chat is capped per visitor, per IP and per day (see [Website chat limits](#website-chat-limits)), so strangers can't run up the bill.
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

Fill in `env.yaml`: `MELONY_MODE`, `AGENT_ID` and `ORIGINS` (website: the sites the chat may run on; app: your app's origins, if it runs on another domain). No secrets go there. Push to `main`: the **Deploy** workflow builds the image and deploys it. The run ends with the live URL.

### 5. Put it on your site or in your app

Website mode, before `</body>`:

```html
<script src="https://YOUR-SERVICE-URL/embed/v1.js" data-title="Ask us" async></script>
```

Options: `data-title`, `data-subtitle`, `data-theme` (light, dark, system), `data-position` (right, left), `data-color`. It only works on origins listed in `ORIGINS`.

App mode (React):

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

App mode only. [`src/auth.ts`](src/auth.ts) is the one place that decides who a signed-in user is. By default it verifies a **Firebase Auth** ID token from the same project. Using other auth? Replace that function: verify your JWT or session cookie, and return `{ id }`. Tools receive that user, and nothing the model says can change it.

## Your tools

[`src/tools.ts`](src/tools.ts) holds the agent's tools. They run in this server with its access. In app mode, `user` is the signed-in user: scope every lookup to `user.id`. In website mode, `user` is an anonymous visitor: keep tools to public information.

## Website chat limits

Website mode only. Visitors get a signed, anonymous token. They see only their own chats, and only the agent's replies: tool calls, tool results and reasoning are removed on the server. Nothing about them is stored except their session list and keyed-hash daily counters.

| Setting | Default | Per UTC day |
| --- | --- | --- |
| `VISITOR_DAILY_LIMIT` | 30 | messages per visitor |
| `IP_DAILY_LIMIT` | 60 | messages per IP address (stored only as a keyed hash) |
| `WEBSITE_DAILY_LIMIT` | 300 | messages from all visitors together |

Removing an origin from `ORIGINS` stops chats from that site immediately.

## Both modes

A customer who needs a website chat and an in-app assistant gets two deployments of this template: two agents on the platform, two API keys, and two repositories, each deployed to its own Firebase project. Put the app one in the project whose Firebase Auth signs your users in. `scripts/setup.sh` names its secrets and identities once per project, so two services in one project would share a key.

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

In app mode, `DEV_USER=alice` signs every request in as alice locally. It is ignored on Cloud Run.

## Upgrades

[`renovate.json`](renovate.json) opens one pull request when new `@melony/*` versions are out. Merge it and the deploy workflow ships it. Enable the [Renovate app](https://github.com/apps/renovate) on the repository to use it.

## Troubleshooting

- **The service URL answers 403 for everyone**: an organization policy may block public services. Ask your Google Cloud admin to allow it for this project.
- **The widget says "This chat isn’t enabled on this website"**: add the page's exact origin (scheme, host and port) to `ORIGINS` and redeploy.
- **A config error on start**: a setting in `env.yaml` or a secret is missing. The log line names it.

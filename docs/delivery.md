# Delivering an agent to a customer

How the Melony agency takes a customer from first call to handover with this SDK. [CONSTITUTION.md](../CONSTITUTION.md) holds the rules; this is the playbook. When the process changes, update this file.

## The model

- **The customer pays a fixed price, once.** They pay the platform (Anthropic or OpenAI) and Google Cloud directly, on their own accounts. They pay us again only if they take the optional Care plan. Prices live on melony.agency and in `../melony-agency/agent/knowledge/melony-agency.md`. Don't repeat them here.
- **So after handover, nothing runs on our side.** Every piece lives in the customer's accounts: the agent, the key, the server, the store, the website widget. If we disappeared, it would keep working.
- **Two platforms:** Anthropic Claude Managed Agents (our default) or the OpenAI Agents API. The customer picks, or we recommend one.

## What a project usually contains

| Need | What we build | Where it runs |
| --- | --- | --- |
| Answer website visitors | A **public agent** with only tools a stranger may use, plus `createMelony` with `auth: visitors(...)` and `@melony/widget` | The customer's Cloud Run, on their domain |
| Assist the app's signed-in users | An **internal agent** with tools that call the customer's systems, plus `createMelony` with the customer's auth, and `@melony/widget` (`getToken` or `data-token-url`) or `@melony/react` | The customer's backend, or their Cloud Run |

- Public (anonymous visitors) and internal agents are always **separate agents** with separate tools, even when one customer needs both. Kinds of signed-in users may share one agent when `instructions` and `tools` are functions of the user. On Cloud Run each is its own deployment of the template (`MELONY_AUTH=visitors` or `users`), with its own repository, project and key.
- Prefer custom tools (`defineTool`) running in the customer's process over MCP servers. Use MCP only when the same tools must also work outside the SDK, for example in Slack.
- An agent that only answers from documents needs no custom tools. Use the platform's own knowledge and file features.

**Hosted Melony Chat** (`../melony-chat`) is not part of a fixed-price delivery. Use it for a quick demo before a deal, or for a customer who chooses to pay us monthly rather than own the setup.

## Onboarding checklist (send this to the customer)

1. **Platform account.** Create an account in the [Claude Console](https://console.anthropic.com) (or OpenAI's) with your own card, and invite us as a developer.
2. **Firebase project.** Create one at [console.firebase.google.com](https://console.firebase.google.com). A Firebase project is also a Google Cloud project; you don't need a second one.
   - Switch it to the **Blaze** plan (pay as you go). Cloud Run needs it. Small usage stays within Google's free tier.
   - Under Project settings → Users and permissions, add us as **Editor**.
3. **GitHub.** Create a repository in your GitHub organisation for the agent's server code and add us. Alternatively, we start in ours and transfer it to you at handover.
4. **Your app, if the assistant goes inside it.** Tell us how users sign in, and give us access to the backend, or a developer who can add a few lines.
5. **Your website, if visitors get a chat.** Give us the domains it will run on, and a subdomain for it, such as `chat.yourcompany.com`.
6. **Real cases.** Collect tickets, emails or questions the agent should handle, and name one person who knows the work.

Stricter customers can grant narrower IAM roles instead of Editor: Cloud Run Admin, Service Account User, Secret Manager Admin, Cloud Datastore Owner, Artifact Registry Admin and Cloud Build Editor.

## Build

1. **Scope:** one job, how it's done today, and how we'll measure it.
2. **Agent:** create the agent (and, on Anthropic, its environment) on the customer's platform account. Write the instructions there. The SDK never sets model, prompts or environment configuration.
3. **Server:** start from [templates/cloud-run](../templates/cloud-run) and set `MELONY_AUTH`, or mount `melony.handler()` in their existing Node backend. For signed-in users, wire `auth` (`src/auth.ts` in the template) to their login.
4. **Tools:** write them with `defineTool`. Each tool gets the user's ID from `{ user }`, never from the model's input. Paste the output of `melony.toolDefinitions()` into the agent's config on the platform.
5. **Approvals:** anything that spends money, changes an account or can't be undone is built as "the agent drafts, a person confirms" in the customer's app.
6. **Test** on the real cases before launch. Record the numbers before and after.
7. **Deploy** with the template's setup script and deploy workflow. The API key and visitor secret go in their Secret Manager, never in the repo or an image. Set a budget alert on the project.

## Handover

- [ ] The code is in the customer's GitHub. Renovate is on, so SDK upgrades arrive as PRs.
- [ ] Every secret is in their Secret Manager. We hold no copies.
- [ ] The widget script tag and every endpoint point at their own domains. Nothing references a Melony domain.
- [ ] They have the docs: what the agent does, what it won't do, how to change its instructions on the platform, and what it costs.
- [ ] We have shown them the before and after numbers.
- [ ] If they don't take the Care plan, our Editor access and platform invites are removed. If they do, we keep the minimum access the work needs.

## Updating customers

We release `@melony/*` as described in the README. In each customer repo, Renovate opens a PR, its tests run, someone merges it, and the deploy workflow ships it. Never break a public API or the widget path (`/embed/v1.js`) within a major version.

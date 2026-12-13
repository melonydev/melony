# Example: Hono server + Vite React page

An order assistant with two custom tools (`list_my_orders`, `get_order`) that read the signed-in user's orders. Switch between "alice" and "bob" in the page to see that each user gets only their own orders and chats.

## Run it

1. Configure the server:

   ```bash
   cp examples/basic/.env.example examples/basic/.env
   ```

   Set `MELONY_PLATFORM` to `anthropic` or `openai`, then fill in that platform's settings:
   - Claude: `ANTHROPIC_API_KEY`, `ANTHROPIC_AGENT_ID`, `ANTHROPIC_ENVIRONMENT_ID` (optional `ANTHROPIC_VAULT_ID`).
   - OpenAI: `OPENAI_API_KEY`, `OPENAI_AGENT_ID` (optional `OPENAI_USE_HOSTED_ENVIRONMENT=true` and `OPENAI_VAULT_ID`).

2. Add this example's tools to your agent (Claude Console, or platform.openai.com/agents). This prints them in the shape `MELONY_PLATFORM` needs:

   ```bash
   pnpm --filter basic tools
   ```

3. From the repo root:

   ```bash
   pnpm install && pnpm build && pnpm dev
   ```

   Open http://localhost:5173.

The demo trusts an `x-demo-user` header so you can switch users. In your app, `user(req)` reads your real session cookie or token.

# Example: Hono server + Vite React page

An order assistant with two custom tools (`list_my_orders`, `get_order`) that read the signed-in user's orders. Switch between "alice" and "bob" in the page to see that each user gets only their own orders and chats.

## Run it

1. In the Claude Console, open your agent and add the custom tools this example defines:

   ```bash
   pnpm --filter basic tools
   ```

   Paste the printed JSON into the agent's tools.

2. Configure the server:

   ```bash
   cp examples/basic/.env.example examples/basic/.env
   ```

   Fill in `ANTHROPIC_API_KEY`, `MELONY_AGENT_ID` and `MELONY_ENVIRONMENT_ID`.

3. From the repo root:

   ```bash
   pnpm install && pnpm build && pnpm dev
   ```

   Open http://localhost:5173.

The demo trusts an `x-demo-user` header so you can switch users. In your app, `user(req)` reads your real session cookie or token.

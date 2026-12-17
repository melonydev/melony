---
"@melony/server": minor
"@melony/widget": minor
---

One handler for signed-in users and anonymous visitors, and the widget for both.

**Breaking (`@melony/server`):** `createVisitorChat` is gone, and `createMelony`'s `user` option is now `auth`.

- Signed-in users: rename `user: (req) => ...` to `auth: (req) => ...`.
- Website visitors: `createVisitorChat({ ...agent, origins, secret, limits, usage, tools })` becomes `createMelony({ ...agent, auth: visitors({ origins, secret, limits, usage }), tools })`. Mount it at `/api/assistant/*` (was `/api/site/*`); the token route is `POST /api/assistant/token`.

**Breaking (`@melony/widget`):** the default endpoint is now `<script origin>/api/assistant` (was `/api/site`). Set `data-endpoint` if you mount elsewhere.

**New (`@melony/widget`):** signed-in users. Give the widget a token from your login with `window.MelonyChat = { getToken }` or `data-token-url="/your/route"` (answers POST with `{ token }`, sent with your site's cookies). It is sent as `Authorization: Bearer`, kept in memory only, and fetched again once on a 401.

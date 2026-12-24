# @melony/widget

## 0.18.0

No changes in this release.

## 0.17.0

### Minor Changes

- 47c0a1d: Show the chat in another language: `lang` and `translations` on `MelonyChat`, or on `window.MelonyChat` for the widget.

## 0.16.0

### Minor Changes

- 1bfba66: Starters: `starters` on `createMelony` puts example questions in an empty chat as buttons, in the website widget and `MelonyChat`. Pass a list, or a function of the user and the page's language. Picking one sends it. With your own layout, use `chat.loadStarters()` and `ChatStarters`. Nothing changes when it is not set.

## 0.15.0

### Minor Changes

- b796e97: Show the agent's image, such as the customer's logo, beside the chat title and in the greeting: `avatarUrl` on `MelonyChat`, `data-avatar` on the widget script tag. Nothing changes when it is not set, and an image that fails to load is left out.

## 0.14.0

### Minor Changes

- 25c9c11: The website chat panel has an expand button in its header. On larger screens it makes the panel up to 800px wide and almost full height, and back. On phones the panel stays full screen. `MelonyChat` takes `headerActions` for extra buttons at the end of its header.

## 0.13.0

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.0

No changes in this release.

## 0.10.0

No changes in this release.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

### Minor Changes

- 125a1b1: One handler for signed-in users and anonymous visitors, and the widget for both.
  
  **Breaking (`@melony/server`):** `createVisitorChat` is gone, and `createMelony`'s `user` option is now `auth`.
  
  - Signed-in users: rename `user: (req) => ...` to `auth: (req) => ...`.
  - Website visitors: `createVisitorChat({ ...agent, origins, secret, limits, usage, tools })` becomes `createMelony({ ...agent, auth: visitors({ origins, secret, limits, usage }), tools })`. Mount it at `/api/assistant/*` (was `/api/site/*`); the token route is `POST /api/assistant/token`.
  
  **Breaking (`@melony/widget`):** the default endpoint is now `<script origin>/api/assistant` (was `/api/site`). Set `data-endpoint` if you mount elsewhere.
  
  **New (`@melony/widget`):** signed-in users. Give the widget a token from your login with `window.MelonyChat = { getToken }` or `data-token-url="/your/route"` (answers POST with `{ token }`, sent with your site's cookies). It is sent as `Authorization: Bearer`, kept in memory only, and fetched again once on a 401.

## 0.5.0

### Minor Changes

- bf0c76d: Website visitors and your own Cloud Run.
  
  - `@melony/server`: `createVisitorChat` runs a website chat for anonymous visitors, with signed visitor tokens bound to allowed origins, CORS for those origins only, per-visitor, per-IP and per-agent daily caps, and replies only (tool calls, results and reasoning are always stripped).
  - `@melony/firestore` (new): Firestore session and usage stores, for Cloud Run and other multi-instance servers.
  - `@melony/widget` (new): the script-tag website chat, served from your own server at `/embed/v1.js`.

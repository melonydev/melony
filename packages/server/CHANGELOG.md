# @melony/server

## 0.18.0

### Minor Changes

- f00dd3c: Different instructions and tools per user: `instructions: (user) => string` on `createMelony` gives a user's new chats their own instructions, and `tools` may now be a function of the user. Both replace the agent's own for that chat only; the agent on the platform never changes. Which tools may run is checked again on every message. Works on both platforms. Nothing changes when they are not set.

### Patch Changes

- @melony/core@0.18.0

## 0.17.0

### Patch Changes

- @melony/core@0.17.0

## 0.16.0

### Minor Changes

- 1bfba66: Starters: `starters` on `createMelony` puts example questions in an empty chat as buttons, in the website widget and `MelonyChat`. Pass a list, or a function of the user and the page's language. Picking one sends it. With your own layout, use `chat.loadStarters()` and `ChatStarters`. Nothing changes when it is not set.

### Patch Changes

- Updated dependencies [1bfba66]
  - @melony/core@0.16.0

## 0.15.0

### Patch Changes

- @melony/core@0.15.0

## 0.14.0

### Patch Changes

- @melony/core@0.14.0

## 0.13.0

### Minor Changes

- 9836215: Widget tools: `defineTool({ widget: "order", ... })` sends the tool's successful result to the browser, and `widgets={{ order: OrderCard }}` on `MelonyChat` or `ChatMessages` draws it in the reply with your own component. Components get `{ data, send, latest }`, which is enough for suggested-reply buttons. A reopened chat draws widgets again from the results the platform kept.

### Patch Changes

- Updated dependencies [9836215]
  - @melony/core@0.13.0

## 0.12.0

### Minor Changes

- cc70429: Attachments can go to your own storage. `attachments.store(file, { user })` runs in your server for each file: return a reference (e.g. an invoice ID) and the agent gets the file's name, type and that reference instead of its bytes, or return undefined to send the file to the model as before. With `store`, any file type can be accepted. The chat shows the file as usual, in history too. The composer also recognizes `.xlsx` files the browser gives no type.

### Patch Changes

- @melony/core@0.12.0

## 0.11.0

### Patch Changes

- @melony/core@0.11.0

## 0.10.0

### Minor Changes

- f8b8b50: The thinking dots now say what the agent is doing: a running tool's `label`, else "Thinking" while the platform reports the model is reasoning, else "Working". A new `thinking` event carries only that state, never the reasoning, and reaches every browser, visitors included. Both adapters send it: Anthropic from `agent.thinking` previews, OpenAI from reasoning items. `MelonyChat` takes `statusText` to replace the two words, and `useChat` returns `thinking`.

### Patch Changes

- Updated dependencies [f8b8b50]
  - @melony/core@0.10.0

## 0.9.0

### Minor Changes

- d37cd99: Let a custom tool declare a `label` ("Checking your orders") that the chat shows beside the thinking dots while it runs. Tool names, inputs and results stay hidden by default.
  
  Reduced-motion users now get still dots and no rise or spinner animation, as intended; the rule had been broken by a stray copy of the retry button styles.

### Patch Changes

- Updated dependencies [d37cd99]
  - @melony/core@0.9.0

## 0.8.0

### Patch Changes

- @melony/core@0.8.0

## 0.7.0

### Minor Changes

- 0fe23cd: File attachments for signed-in users. Turn on `attachments` in `createMelony` and pass `attachments={{ accept: ATTACHMENT_TYPES[platform] }}` to `<MelonyChat>`: a paperclip in the composer (plus paste and drop) sends images, text files and, on Anthropic, PDFs with the message. The server checks type, size and count, and never stores files; they go to the platform inside the message. History shows each message's files by name. Not available for website visitors.
  
  Breaking for custom adapters: `PlatformAdapter.runTurn` now takes `{ text, attachments }` instead of a string.

### Patch Changes

- Updated dependencies [0fe23cd]
  - @melony/core@0.7.0

## 0.6.0

### Minor Changes

- 125a1b1: One handler for signed-in users and anonymous visitors, and the widget for both.
  
  **Breaking (`@melony/server`):** `createVisitorChat` is gone, and `createMelony`'s `user` option is now `auth`.
  
  - Signed-in users: rename `user: (req) => ...` to `auth: (req) => ...`.
  - Website visitors: `createVisitorChat({ ...agent, origins, secret, limits, usage, tools })` becomes `createMelony({ ...agent, auth: visitors({ origins, secret, limits, usage }), tools })`. Mount it at `/api/assistant/*` (was `/api/site/*`); the token route is `POST /api/assistant/token`.
  
  **Breaking (`@melony/widget`):** the default endpoint is now `<script origin>/api/assistant` (was `/api/site`). Set `data-endpoint` if you mount elsewhere.
  
  **New (`@melony/widget`):** signed-in users. Give the widget a token from your login with `window.MelonyChat = { getToken }` or `data-token-url="/your/route"` (answers POST with `{ token }`, sent with your site's cookies). It is sent as `Authorization: Bearer`, kept in memory only, and fetched again once on a 401.

### Patch Changes

- @melony/core@0.6.0

## 0.5.0

### Minor Changes

- bf0c76d: Website visitors and your own Cloud Run.
  
  - `@melony/server`: `createVisitorChat` runs a website chat for anonymous visitors, with signed visitor tokens bound to allowed origins, CORS for those origins only, per-visitor, per-IP and per-agent daily caps, and replies only (tool calls, results and reasoning are always stripped).
  - `@melony/firestore` (new): Firestore session and usage stores, for Cloud Run and other multi-instance servers.
  - `@melony/widget` (new): the script-tag website chat, served from your own server at `/embed/v1.js`.

### Patch Changes

- @melony/core@0.5.0

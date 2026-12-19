# @melony/react

A calm chat UI for a Melony server.

```tsx
import { MelonyChat } from "@melony/react"
import "@melony/react/styles.css"

<MelonyChat endpoint="/api/assistant" title="Assistant" />
```

Give it a parent with a height; it fills it. Props: `endpoint`, `title`, `subtitle`, `placeholder`, `greeting`, `hint`, `autoFocus`, `className`, `attachments`, `statusText` (replaces "Working" and "Thinking" beside the dots, e.g. `{ working: "…", thinking: "…" }`), plus every `useChat` option (`headers` for auth tokens, `credentials`, `initialSessionId`, `onSessionChange`, `onEvent`, `fetch`).

To let users attach files (paperclip, paste or drop), turn on `attachments` on the server and pass the same types here:

```tsx
import { ATTACHMENT_TYPES, MelonyChat } from "@melony/react"

<MelonyChat endpoint="/api/assistant" attachments={{ accept: ATTACHMENT_TYPES.anthropic }} />
```

Theme it by overriding `--melony-*` variables on `.melony`. Dark mode follows a `.dark` class on an ancestor, or `data-theme="dark"` on the chat.

## `useChat(options)`

Headless state for your own UI: `messages`, `status` (`ready` | `submitted` | `streaming`), `sessionId`, `send(text, attachments?)`, `stop`, `newChat`, `openSession`, `sessions`, `loadSessions`, `error`, plus `activity` (a running tool's label) and `thinking` (the platform says the model is reasoning).

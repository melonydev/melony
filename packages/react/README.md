# @melony/react

A calm chat UI for a Melony server.

```tsx
import { MelonyChat } from "@melony/react"
import "@melony/react/styles.css"

<MelonyChat endpoint="/api/assistant" title="Assistant" />
```

Give it a parent with a height; it fills it. Props: `endpoint`, `title`, `subtitle`, `placeholder`, `greeting`, `hint`, `autoFocus`, `className`, plus every `useChat` option (`headers` for auth tokens, `credentials`, `initialSessionId`, `onSessionChange`, `onEvent`, `fetch`).

Theme it by overriding `--melony-*` variables on `.melony`. Dark mode follows a `.dark` class on an ancestor, or `data-theme="dark"` on the chat.

## `useChat(options)`

Headless state for your own UI: `messages`, `status` (`ready` | `submitted` | `streaming`), `sessionId`, `send`, `stop`, `newChat`, `openSession`, `sessions`, `loadSessions`, `error`.

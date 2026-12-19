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

If the server keeps some files in your own storage (`attachments.store`), add those types to `accept` too, and the same `maxBytes`.

Theme it by overriding `--melony-*` variables on `.melony`. Dark mode follows a `.dark` class on an ancestor, or `data-theme="dark"` on the chat.

## Building blocks

When the app has its own header, or wants history in a side panel, build the chat from the parts `MelonyChat` is made of:

```tsx
import { ChatHistory, ChatMessages, ChatScroll, Composer, useChat } from "@melony/react"

const chat = useChat({ endpoint: "/api/assistant" })
const busy = chat.status !== "ready"

<header>
  <button onClick={chat.newChat} disabled={busy}>New chat</button>
  <button onClick={() => setShowHistory(true)} disabled={busy}>Previous chats</button>
</header>

{showHistory ? (
  <aside className="melony">
    <ChatHistory chat={chat} onOpen={() => setShowHistory(false)} />
  </aside>
) : null}

<main className="melony">
  <ChatScroll messages={chat.messages}>
    {chat.messages.length ? (
      <ChatMessages messages={chat.messages} isWaiting={busy} activity={chat.activity} thinking={chat.thinking} agentName="Assistant" />
    ) : (
      <YourEmptyState />
    )}
  </ChatScroll>
  <Composer onSubmit={chat.send} onStop={chat.stop} status={chat.status} />
</main>
```

- Put `className="melony"` on each region that holds a part. The styles and `--melony-*` variables live there. The parts fill a parent with a height, like `MelonyChat`.
- `ChatScroll` follows new content while the reader is at the bottom and leaves them alone once they scroll up. Give it a flex column parent.
- `ChatHistory` loads the user's chats once each time it appears, with loading, empty and "Try again" states. Picking a chat opens it, then calls `onOpen`.
- `chat.openSession` does nothing while a reply is coming. `chat.newChat` stops the reply first.
- Show `chat.isLoadingMessages` and `chat.error` your own way.

## `useChat(options)`

Headless state for your own UI: `messages`, `status` (`ready` | `submitted` | `streaming`), `sessionId`, `send(text, attachments?)`, `stop`, `newChat`, `openSession`, `sessions`, `loadSessions`, `error`, plus `activity` (a running tool's label) and `thinking` (the platform says the model is reasoning).

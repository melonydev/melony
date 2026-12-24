# @melony/react

A calm chat UI for a Melony server.

```tsx
import { MelonyChat } from "@melony/react"
import "@melony/react/styles.css"

<MelonyChat endpoint="/api/assistant" title="Assistant" />
```

Give it a parent with a height; it fills it. Props: `endpoint`, `title`, `subtitle`, `avatarUrl` (an image for the agent, such as your logo, beside the title and in the greeting), `placeholder`, `greeting`, `hint`, `autoFocus`, `className`, `attachments`, `statusText` (replaces "Working" and "Thinking" beside the dots, e.g. `{ working: "…", thinking: "…" }`), `headerActions` (extra buttons at the end of the header), `translations` (the chat's own text in another language, by its English text, e.g. `{ "New chat": "Nouveau chat" }`), plus every `useChat` option (`headers` for auth tokens, `credentials`, `lang`, `initialSessionId`, `onSessionChange`, `onEvent`, `fetch`).

To let users attach files (paperclip, paste or drop), turn on `attachments` on the server and pass the same types here:

```tsx
import { ATTACHMENT_TYPES, MelonyChat } from "@melony/react"

<MelonyChat endpoint="/api/assistant" attachments={{ accept: ATTACHMENT_TYPES.anthropic }} />
```

If the server keeps some files in your own storage (`attachments.store`), add those types to `accept` too, and the same `maxBytes`.

Theme it by overriding `--melony-*` variables on `.melony`. Dark mode follows a `.dark` class on an ancestor, or `data-theme="dark"` on the chat.

If the server has [`starters`](../server#starters), an empty chat shows them as buttons under the greeting.

## Building blocks

When the app has its own header, or wants history in a side panel, build the chat from the parts `MelonyChat` is made of:

```tsx
import { ChatHistory, ChatMessages, ChatScroll, ChatStarters, Composer, useChat } from "@melony/react"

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
      <>
        <YourEmptyState />
        <ChatStarters starters={chat.starters} send={chat.send} />
      </>
    )}
  </ChatScroll>
  <Composer onSubmit={chat.send} onStop={chat.stop} status={chat.status} />
</main>
```

- Put `className="melony"` on each region that holds a part. The styles and `--melony-*` variables live there. The parts fill a parent with a height, like `MelonyChat`.
- `ChatScroll` follows new content while the reader is at the bottom and leaves them alone once they scroll up. Give it a flex column parent.
- `ChatHistory` loads the user's chats once each time it appears, with loading, empty and "Try again" states. Picking a chat opens it, then calls `onOpen`.
- `ChatStarters` shows the server's starters once you call `chat.loadStarters()`, for example in an effect when your chat first appears.
- `chat.openSession` does nothing while a reply is coming. `chat.newChat` stops the reply first.
- Show `chat.isLoadingMessages` and `chat.error` your own way.

## Widgets

A server tool with `widget: "order"` puts its result in the reply. Register a component under that name; it gets `{ data, send, latest }`:

```tsx
import type { WidgetProps } from "@melony/react"

function OrderCard({ data }: WidgetProps<{ id: string; total: number }>) {
  return <div className="order-card">Order {data.id}: {data.total} €</div>
}

/** Suggested replies: buttons until the user answers. */
function NextSteps({ data, send, latest }: WidgetProps<{ options: string[] }>) {
  if (!latest) return null
  return data.options.map((text) => <button key={text} onClick={() => send(text)}>{text}</button>)
}

<MelonyChat endpoint="/api/assistant" widgets={{ order: OrderCard, "next-steps": NextSteps }} />
// or, from parts:
<ChatMessages messages={chat.messages} widgets={widgets} send={chat.send} /* … */ />
```

- `data` is the tool's result as the agent got it. Check its shape: a reopened chat passes what the tool returned back then.
- `send(text)` sends a message as the user. `latest` is true while the widget's reply is the last message.
- A widget with no registered component isn't shown, and one that throws shows nothing instead of breaking the chat.
- Style widgets yourself. The website [widget](../widget) has no way to register components, so it shows none.

## `useChat(options)`

Headless state for your own UI: `messages`, `status` (`ready` | `submitted` | `streaming`), `sessionId`, `send(text, attachments?)`, `stop`, `newChat`, `openSession`, `sessions`, `loadSessions`, `starters`, `loadStarters`, `error`, plus `activity` (a running tool's label) and `thinking` (the platform says the model is reasoning).

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import type { SessionSummary } from "@melony/core"
import { Composer, type ComposerAttachments } from "./composer.js"
import { AlertIcon, BackIcon, HistoryIcon, NewChatIcon } from "./icons.js"
import { ChatMessages, type StatusText } from "./messages.js"
import { useChat, type UseChatOptions } from "./use-chat.js"

export type MelonyChatProps = UseChatOptions & {
  /** Shown in the header and greeting. */
  title?: string
  /** Small line under the title. */
  subtitle?: string
  placeholder?: string
  /** Replaces the default greeting on an empty chat. */
  greeting?: ReactNode
  /** Small text under the composer. */
  hint?: ReactNode
  autoFocus?: boolean
  className?: string
  /** Show the attach button. Match the server's `attachments` option. Off by default. */
  attachments?: ComposerAttachments
  /** Replaces "Working" and "Thinking" beside the dots, e.g. to translate them. */
  statusText?: StatusText
}

/** A complete chat: header, history, messages and composer. Import "@melony/react/styles.css". */
export function MelonyChat({
  title = "Assistant",
  subtitle,
  placeholder,
  greeting,
  hint = "AI can make mistakes. Check important info.",
  autoFocus = false,
  className,
  attachments,
  statusText,
  ...options
}: MelonyChatProps) {
  const chat = useChat(options)
  const [showHistory, setShowHistory] = useState(false)
  const isBusy = chat.status !== "ready"

  // History loads once per open, from the click. A failure shows "Try again"
  // instead of retrying, so a down server never gets a stream of requests.
  const openHistory = () => {
    setShowHistory(true)
    void chat.loadSessions()
  }

  let body: ReactNode
  if (showHistory) {
    body = (
      <History
        sessions={chat.sessions}
        isLoading={chat.isLoadingSessions}
        error={chat.sessionsError}
        onRetry={() => void chat.loadSessions()}
        activeId={chat.sessionId}
        onOpen={(id) => {
          chat.openSession(id)
          setShowHistory(false)
        }}
      />
    )
  } else if (chat.error && !chat.messages.length) {
    body = <Notice message={chat.error} />
  } else if (chat.isLoadingMessages && !chat.messages.length) {
    body = <div className="melony-center melony-spinner" role="status" aria-label="Loading chat" />
  } else if (!chat.messages.length) {
    body = greeting ?? (
      <div className="melony-center melony-greeting melony-rise">
        <h2>Hi, I’m {title}</h2>
        <p>Ask me anything.</p>
      </div>
    )
  } else {
    body = (
      <ScrollArea dependency={chat.messages}>
        <ChatMessages
          messages={chat.messages}
          isWaiting={isBusy}
          activity={chat.activity}
          thinking={chat.thinking}
          statusText={statusText}
          agentName={title}
        />
      </ScrollArea>
    )
  }

  return (
    <section className={["melony", className].filter(Boolean).join(" ")} aria-label={title}>
      <header className="melony-header">
        {showHistory ? (
          <>
            <button type="button" className="melony-icon-button" onClick={() => setShowHistory(false)} aria-label="Back to chat">
              <BackIcon />
            </button>
            <h1 className="melony-title">Previous chats</h1>
          </>
        ) : (
          <div className="melony-heading">
            <h1 className="melony-title">{title}</h1>
            {subtitle ? <p className="melony-subtitle">{subtitle}</p> : null}
          </div>
        )}
        {!showHistory ? (
          <button
            type="button"
            className="melony-icon-button"
            onClick={openHistory}
            disabled={isBusy}
            aria-label="Previous chats"
            title="Previous chats"
          >
            <HistoryIcon />
          </button>
        ) : null}
        {chat.sessionId || chat.messages.length || showHistory ? (
          <button
            type="button"
            className="melony-icon-button"
            onClick={() => {
              chat.newChat()
              setShowHistory(false)
            }}
            disabled={isBusy}
            aria-label="New chat"
            title="New chat"
          >
            <NewChatIcon />
          </button>
        ) : null}
      </header>

      <div className="melony-body">{body}</div>

      {!showHistory ? (
        <Composer
          onSubmit={chat.send}
          onStop={chat.stop}
          status={chat.status}
          placeholder={placeholder ?? `Message ${title}`}
          autoFocus={autoFocus}
          hint={hint}
          attachments={attachments}
        />
      ) : null}
    </section>
  )
}

/** Follows new content while the reader is at the bottom; leaves them alone once they scroll up. */
function ScrollArea({ dependency, children }: { dependency: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)

  useLayoutEffect(() => {
    const node = ref.current
    if (node && pinned.current) node.scrollTop = node.scrollHeight
  }, [dependency])

  return (
    <div
      ref={ref}
      className="melony-scroll"
      onScroll={(event) => {
        const node = event.currentTarget
        pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48
      }}
    >
      {children}
    </div>
  )
}

function History({
  sessions,
  isLoading,
  error,
  onRetry,
  activeId,
  onOpen,
}: {
  sessions?: SessionSummary[]
  isLoading: boolean
  error?: string
  onRetry: () => void
  activeId?: string
  onOpen: (id: string) => void
}) {
  if (error && !isLoading) {
    return (
      <div className="melony-center melony-notice" role="alert">
        <AlertIcon />
        <p>{error}</p>
        <button type="button" className="melony-retry" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  }
  if (isLoading || !sessions) {
    return <div className="melony-center melony-spinner" role="status" aria-label="Loading chats" />
  }
  if (!sessions.length) return <Notice message="No previous chats yet." quiet />
  return (
    <ul className="melony-history melony-rise">
      {sessions.map((session) => (
        <li key={session.id}>
          <button
            type="button"
            onClick={() => onOpen(session.id)}
            aria-current={session.id === activeId ? "true" : undefined}
          >
            <span className="melony-history-row">
              <span className="melony-history-title">{session.title || "New chat"}</span>
              <span className="melony-history-date">{shortDate(session.updatedAt)}</span>
            </span>
            <span className="melony-history-preview">{session.preview}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function Notice({ message, quiet = false }: { message: string; quiet?: boolean }) {
  return (
    <div className="melony-center melony-notice" role={quiet ? undefined : "alert"}>
      {quiet ? null : <AlertIcon />}
      <p>{message}</p>
    </div>
  )
}

function shortDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

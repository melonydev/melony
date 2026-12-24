import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Composer, type ComposerAttachments } from "./composer.js"
import { AlertIcon, BackIcon, HistoryIcon, NewChatIcon } from "./icons.js"
import { ChatMessages, type StatusText, type Widgets } from "./messages.js"
import { translate, TranslationsContext, useTranslate, type Translations } from "./translate.js"
import { useChat, type ChatMessage, type UseChat, type UseChatOptions } from "./use-chat.js"

export type MelonyChatProps = UseChatOptions & {
  /** Shown in the header and greeting. */
  title?: string
  /** Small line under the title. */
  subtitle?: string
  /** An image URL for the agent, such as your logo: shown beside the title and in the greeting. */
  avatarUrl?: string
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
  /** The chat's own text in another language, by its English text. Set `lang` with it, for dates. */
  translations?: Translations
  /** Your components for widget tools, by the tool's `widget` name. */
  widgets?: Widgets
  /** Extra buttons at the end of the header, e.g. an expand button. */
  headerActions?: ReactNode
}

/** A complete chat: header, history, messages and composer. Import "@melony/react/styles.css". */
export function MelonyChat({
  title = "Assistant",
  subtitle,
  avatarUrl,
  placeholder,
  greeting,
  hint,
  autoFocus = false,
  className,
  attachments,
  statusText,
  translations,
  widgets,
  headerActions,
  ...options
}: MelonyChatProps) {
  const chat = useChat(options)
  const { lang } = options
  const language = useMemo(() => ({ lang, translations }), [lang, translations])
  const t = (text: string, values?: Record<string, string>) => translate(translations, text, values)
  const [showHistory, setShowHistory] = useState(false)
  const isBusy = chat.status !== "ready"

  // Asked for once, the first time an empty chat shows.
  const isEmpty = !showHistory && !chat.messages.length && !chat.isLoadingMessages && !chat.error
  const { loadStarters } = chat
  const askedForStarters = useRef(false)
  useEffect(() => {
    if (!isEmpty || askedForStarters.current) return
    askedForStarters.current = true
    void loadStarters()
  }, [isEmpty, loadStarters])

  let body: ReactNode
  if (showHistory) {
    body = (
      <ChatHistory chat={chat} onOpen={() => setShowHistory(false)} />
    )
  } else if (chat.error && !chat.messages.length) {
    body = <Notice message={t(chat.error)} />
  } else if (chat.isLoadingMessages && !chat.messages.length) {
    body = <div className="melony-center melony-spinner" role="status" aria-label={t("Loading chat")} />
  } else if (!chat.messages.length) {
    body = (
      <div className="melony-scroll melony-empty">
        {greeting ?? (
          <div className="melony-center melony-greeting melony-rise">
            <Avatar src={avatarUrl} size="large" />
            <h2>{t("Hi, I’m {title}", { title })}</h2>
            <p>{t("Ask me anything.")}</p>
          </div>
        )}
        <ChatStarters starters={chat.starters} send={chat.send} />
      </div>
    )
  } else {
    body = (
      <ChatScroll messages={chat.messages}>
        <ChatMessages
          messages={chat.messages}
          isWaiting={isBusy}
          activity={chat.activity}
          thinking={chat.thinking}
          statusText={statusText}
          agentName={title}
          widgets={widgets}
          send={chat.send}
        />
      </ChatScroll>
    )
  }

  return (
    <TranslationsContext.Provider value={language}>
      <section className={["melony", className].filter(Boolean).join(" ")} aria-label={title} lang={lang}>
        <header className="melony-header">
          {showHistory ? (
            <>
              <button type="button" className="melony-icon-button" onClick={() => setShowHistory(false)} aria-label={t("Back to chat")}>
                <BackIcon />
              </button>
              <h1 className="melony-title">{t("Previous chats")}</h1>
            </>
          ) : (
            <>
              <Avatar src={avatarUrl} />
              <div className="melony-heading">
                <h1 className="melony-title">{title}</h1>
                {subtitle ? <p className="melony-subtitle">{subtitle}</p> : null}
              </div>
            </>
          )}
          {!showHistory ? (
            <button
              type="button"
              className="melony-icon-button"
              onClick={() => setShowHistory(true)}
              disabled={isBusy}
              aria-label={t("Previous chats")}
              title={t("Previous chats")}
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
              aria-label={t("New chat")}
              title={t("New chat")}
            >
              <NewChatIcon />
            </button>
          ) : null}
          {headerActions}
        </header>

        <div className="melony-body">{body}</div>

        {!showHistory ? (
          <Composer
            onSubmit={chat.send}
            onStop={chat.stop}
            status={chat.status}
            placeholder={placeholder ?? t("Message {title}", { title })}
            autoFocus={autoFocus}
            hint={hint === undefined ? t("AI can make mistakes. Check important info.") : hint}
            attachments={attachments}
          />
        ) : null}
      </section>
    </TranslationsContext.Provider>
  )
}

/**
 * The scrolling message area. Follows new content while the reader is at the bottom and
 * leaves them alone once they scroll up. Put it in a flex column with a height.
 */
export function ChatScroll({ messages, children }: { messages: ChatMessage[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)

  useLayoutEffect(() => {
    const node = ref.current
    if (node && pinned.current) node.scrollTop = node.scrollHeight
  }, [messages])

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

/** The server's starters as buttons, for an empty chat. Picking one sends it. Nothing when there are none. */
export function ChatStarters({ starters, send }: Pick<UseChat, "starters" | "send">) {
  if (!starters.length) return null
  return (
    <ul className="melony-starters melony-rise">
      {starters.map((text) => (
        <li key={text}>
          <button type="button" onClick={() => send(text)}>
            {text}
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * The list of the user's previous chats. Loads the list once when it appears; a failure shows
 * "Try again" instead of retrying, so a down server never gets a stream of requests.
 * Picking a chat opens it, then calls `onOpen`.
 */
export function ChatHistory({
  chat,
  onOpen,
}: {
  chat: Pick<UseChat, "sessions" | "isLoadingSessions" | "sessionsError" | "loadSessions" | "sessionId" | "openSession">
  onOpen?: (sessionId: string) => void
}) {
  const { sessions, isLoadingSessions: isLoading, sessionsError: error, loadSessions } = chat
  const t = useTranslate()
  const { lang } = useContext(TranslationsContext)
  const loaded = useRef(false)
  // Before paint, so a reopened list never flashes last time's chats.
  useLayoutEffect(() => {
    if (loaded.current) return
    loaded.current = true
    void loadSessions()
  }, [loadSessions])

  if (error && !isLoading) {
    return (
      <div className="melony-center melony-notice" role="alert">
        <AlertIcon />
        <p>{t(error)}</p>
        <button type="button" className="melony-retry" onClick={() => void loadSessions()}>
          {t("Try again")}
        </button>
      </div>
    )
  }
  if (isLoading || !sessions) {
    return <div className="melony-center melony-spinner" role="status" aria-label={t("Loading chats")} />
  }
  if (!sessions.length) return <Notice message={t("No previous chats yet.")} quiet />
  return (
    <ul className="melony-history melony-rise">
      {sessions.map((session) => (
        <li key={session.id}>
          <button
            type="button"
            onClick={() => {
              chat.openSession(session.id)
              onOpen?.(session.id)
            }}
            aria-current={session.id === chat.sessionId ? "true" : undefined}
          >
            <span className="melony-history-row">
              <span className="melony-history-title">{session.title || t("New chat")}</span>
              <span className="melony-history-date">{shortDate(session.updatedAt, lang)}</span>
            </span>
            <span className="melony-history-preview">{session.preview}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The agent's image, or nothing: no image, or one that fails to load, leaves the title alone. */
function Avatar({ src, size }: { src?: string; size?: "large" }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) return null
  return (
    <span className={size === "large" ? "melony-avatar melony-avatar-large" : "melony-avatar"} aria-hidden="true">
      <img src={src} alt="" draggable={false} onError={() => setFailed(src)} />
    </span>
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

function shortDate(value: string, lang: string | undefined) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const now = new Date()
  // Chrome has no dates in some languages, such as Georgian, and would write them in English: digits only then.
  const digits = Boolean(lang && !Intl.DateTimeFormat.supportedLocalesOf(lang).length)
  const locale = digits ? "en-GB" : lang
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
  }
  return date.toLocaleDateString(locale, {
    month: digits ? "2-digit" : "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

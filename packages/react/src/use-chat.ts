import { useCallback, useEffect, useRef, useState } from "react"
import type {
  AttachmentUpload,
  ListSessionsResponse,
  Message,
  MelonyEvent,
  ReadSessionResponse,
  SessionSummary,
  StartersResponse,
} from "@melony/core"
import { AssistantMessageBuilder } from "./assistant-message.js"
import { readError, readSse } from "./sse.js"

/** A message in the chat. `error` is client-only: a failure shown under the reply. */
export type ChatMessage = Message & { error?: string }

export type ChatStatus = "ready" | "submitted" | "streaming"

export type HeadersOption = HeadersInit | (() => HeadersInit | Promise<HeadersInit>)

export type UseChatOptions = {
  /** Where the Melony handler is mounted, e.g. "/api/assistant". */
  endpoint: string
  /** Extra headers, e.g. your auth token. A function is called per request. */
  headers?: HeadersOption
  /** The chat's language, e.g. "ka". Defaults to the page's `<html lang>`. The server's starters get it. */
  lang?: string
  /** Defaults to "same-origin", so your session cookie is sent. */
  credentials?: RequestCredentials
  /** Open this session on mount. */
  initialSessionId?: string
  onSessionChange?: (sessionId: string | undefined) => void
  onEvent?: (event: MelonyEvent) => void
  fetch?: typeof fetch
}

export type UseChat = {
  messages: ChatMessage[]
  sessionId: string | undefined
  status: ChatStatus
  /** What the agent is doing right now, from a running tool's `label`. */
  activity: string | undefined
  /** The platform says the model is reasoning right now. */
  thinking: boolean
  /** A failure loading a chat or the history; reply errors live on the message. */
  error: string | undefined
  isLoadingMessages: boolean
  /** Send a message, with any files the composer read. */
  send: (text: string, attachments?: AttachmentUpload[]) => void
  stop: () => void
  newChat: () => void
  openSession: (sessionId: string) => void
  sessions: SessionSummary[] | undefined
  isLoadingSessions: boolean
  /** A failure loading the history list. */
  sessionsError: string | undefined
  /** Fetch the history list. Called on demand only; it never retries by itself. */
  loadSessions: () => Promise<void>
  /** Messages the server offers for an empty chat. Empty until `loadStarters` has them. */
  starters: string[]
  /** Fetch the starters. Called on demand only; a failure leaves them empty. */
  loadStarters: () => Promise<void>
}

export function useChat(options: UseChatOptions): UseChat {
  const optionsRef = useRef(options)
  useEffect(() => {
    optionsRef.current = options
  })

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [sessionId, setSessionIdState] = useState<string | undefined>(options.initialSessionId)
  const [status, setStatus] = useState<ChatStatus>("ready")
  const [activity, setActivity] = useState<string>()
  const [thinking, setThinking] = useState(false)
  const [error, setError] = useState<string>()
  const [isLoadingMessages, setIsLoadingMessages] = useState(Boolean(options.initialSessionId))
  const [sessions, setSessions] = useState<SessionSummary[]>()
  const [isLoadingSessions, setIsLoadingSessions] = useState(false)
  const [sessionsError, setSessionsError] = useState<string>()

  const [starters, setStarters] = useState<string[]>([])

  const sessionRef = useRef(sessionId)
  const abortRef = useRef<AbortController | null>(null)
  const loadRef = useRef(0)

  const setSessionId = useCallback((next: string | undefined) => {
    sessionRef.current = next
    setSessionIdState(next)
    optionsRef.current.onSessionChange?.(next)
  }, [])

  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    const { endpoint, headers, credentials, fetch: customFetch } = optionsRef.current
    const extra = typeof headers === "function" ? await headers() : headers
    const merged = new Headers(extra)
    if (init.body) merged.set("content-type", "application/json")
    return (customFetch ?? fetch)(`${endpoint.replace(/\/$/, "")}${path}`, {
      ...init,
      headers: merged,
      credentials: credentials ?? "same-origin",
    })
  }, [])

  const loadMessages = useCallback(
    async (id: string) => {
      // Callers set the loading state; this only settles it.
      const ticket = ++loadRef.current
      try {
        const response = await request(`/sessions/${encodeURIComponent(id)}`)
        if (ticket !== loadRef.current) return
        if (response.status === 404) {
          // A chat the server no longer knows (or never belonged to this user): start over.
          setSessionId(undefined)
          setMessages([])
          return
        }
        if (!response.ok) throw new Error(await readError(response))
        const body = (await response.json()) as ReadSessionResponse
        if (ticket === loadRef.current) setMessages(body.messages)
      } catch (cause) {
        if (ticket === loadRef.current) setError(errorText(cause))
      } finally {
        if (ticket === loadRef.current) setIsLoadingMessages(false)
      }
    },
    [request, setSessionId],
  )

  const initialSessionId = useRef(options.initialSessionId)
  useEffect(() => {
    if (initialSessionId.current) void loadMessages(initialSessionId.current)
    return () => abortRef.current?.abort()
  }, [loadMessages])

  const loadSessions = useCallback(async () => {
    setIsLoadingSessions(true)
    setSessionsError(undefined)
    try {
      const response = await request("/sessions")
      if (!response.ok) throw new Error(await readError(response))
      const body = (await response.json()) as ListSessionsResponse
      setSessions(body.sessions)
    } catch (cause) {
      setSessionsError(errorText(cause))
    } finally {
      setIsLoadingSessions(false)
    }
  }, [request])

  const loadStarters = useCallback(async () => {
    try {
      const lang = optionsRef.current.lang || document.documentElement.lang
      const response = await request(`/starters${lang ? `?lang=${encodeURIComponent(lang)}` : ""}`)
      if (response.ok) setStarters(((await response.json()) as StartersResponse).starters)
    } catch {
      // Optional: the chat works without them, and sending a message reports a real problem.
    }
  }, [request])

  const send = useCallback(
    (text: string, attachments: AttachmentUpload[] = []) => {
      const content = text.trim()
      if ((!content && !attachments.length) || abortRef.current) return

      const controller = new AbortController()
      abortRef.current = controller
      loadRef.current++
      setIsLoadingMessages(false)
      setError(undefined)
      setStatus("submitted")

      const stamp = Date.now()
      const assistantId = `assistant-${stamp}`
      const builder = new AssistantMessageBuilder()
      const running = new Map<string, string>()
      let shown = false

      setMessages((current) => [
        ...current,
        {
          id: `user-${stamp}`,
          role: "user",
          content,
          createdAt: new Date().toISOString(),
          ...(attachments.length
            ? { attachments: attachments.map(({ name, mediaType }) => ({ name, mediaType })) }
            : {}),
        },
      ])

      const writeAssistant = () => {
        const snapshot = builder.snapshot()
        const message: ChatMessage = {
          id: assistantId,
          role: "assistant",
          createdAt: new Date().toISOString(),
          ...snapshot,
        }
        // Updaters run later, so decide append-or-replace from the list itself.
        setMessages((current) =>
          current.some((item) => item.id === assistantId)
            ? current.map((item) => (item.id === assistantId ? { ...message, createdAt: item.createdAt } : item))
            : [...current, message],
        )
        if (!shown) setStatus("streaming")
        shown = true
      }

      void (async () => {
        try {
          const current = sessionRef.current
          const path = current ? `/sessions/${encodeURIComponent(current)}/messages` : "/sessions"
          const response = await request(path, {
            method: "POST",
            body: JSON.stringify(attachments.length ? { message: content, attachments } : { message: content }),
            signal: controller.signal,
          })
          if (!response.ok) throw new Error(await readError(response))

          await readSse(response, (event) => {
            optionsRef.current.onEvent?.(event)
            if (event.type === "session") setSessionId(event.sessionId)
            if (event.type === "activity") {
              if (event.label) running.set(event.callId, event.label)
              else running.delete(event.callId)
              setActivity([...running.values()].at(-1))
            }
            if (event.type === "thinking") setThinking(event.active)
            if (builder.apply(event)) writeAssistant()
          })
        } catch (cause) {
          if (controller.signal.aborted) return
          builder.apply({ type: "error", message: errorText(cause) })
          writeAssistant()
        } finally {
          if (abortRef.current === controller) abortRef.current = null
          setStatus("ready")
          setActivity(undefined)
          setThinking(false)
        }
      })()
    },
    [request, setSessionId],
  )

  const stop = useCallback(() => {
    const controller = abortRef.current
    if (!controller) return
    controller.abort()
    abortRef.current = null
    setStatus("ready")
    setActivity(undefined)
    setThinking(false)
    const id = sessionRef.current
    if (id) void request(`/sessions/${encodeURIComponent(id)}/cancel`, { method: "POST" }).catch(() => {})
  }, [request])

  const newChat = useCallback(() => {
    stop()
    loadRef.current++
    setSessionId(undefined)
    setMessages([])
    setError(undefined)
    setIsLoadingMessages(false)
  }, [setSessionId, stop])

  const openSession = useCallback(
    (id: string) => {
      if (abortRef.current) return
      setSessionId(id)
      setMessages([])
      setError(undefined)
      setIsLoadingMessages(true)
      void loadMessages(id)
    },
    [loadMessages, setSessionId],
  )

  return {
    messages,
    sessionId,
    status,
    activity,
    thinking,
    error,
    isLoadingMessages,
    send,
    stop,
    newChat,
    openSession,
    sessions,
    isLoadingSessions,
    sessionsError,
    loadSessions,
    starters,
    loadStarters,
  }
}

function errorText(cause: unknown) {
  if (cause instanceof Error && cause.message) return cause.message
  return "The agent request failed."
}

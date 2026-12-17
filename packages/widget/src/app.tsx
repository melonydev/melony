import { MelonyChat } from "@melony/react"
import styles from "@melony/react/styles.css?inline"
import { createRoot } from "react-dom/client"

// The chat panel. The loader (embed/v1.js) calls mount() on first open, with
// the shadow root it drew the launcher in. Everything renders inside that root.

type MountConfig = {
  endpoint: string
  /** Signed-in users: returns a token from the page's own login. */
  getToken?: () => string | Promise<string>
  /** Signed-in users: a URL on the page's own site that answers POST with { token }. */
  tokenUrl?: string
  title: string
  subtitle?: string
  dark: boolean
  root: ShadowRoot
  panel: HTMLElement
}

export function mount(config: MountConfig) {
  const style = document.createElement("style")
  style.textContent = styles + PANEL_CSS
  config.root.appendChild(style)

  const container = document.createElement("div")
  container.className = config.dark ? "melony-widget dark" : "melony-widget"
  config.panel.replaceChildren(container)

  const getToken = config.getToken ?? (config.tokenUrl ? tokenFromUrl(config.tokenUrl) : undefined)
  const caller = getToken ? userSession(config.endpoint, getToken) : visitorSession(config.endpoint)
  createRoot(container).render(
    <MelonyChat
      endpoint={config.endpoint}
      fetch={caller.fetch}
      credentials="omit"
      title={config.title}
      subtitle={config.subtitle || undefined}
      initialSessionId={caller.lastSession()}
      onSessionChange={caller.rememberSession}
    />,
  )
}

const PANEL_CSS = `
.melony-widget { height: 100%; display: flex; flex-direction: column; }
.melony-widget > .melony { flex: 1; min-height: 0; height: 100%; border: 0; border-radius: 0; }
`

/**
 * A signed-in user. The token comes from the page's own login and stays in
 * memory only. A 401 (expired token) asks for a fresh one, once. The last chat
 * is kept for this tab only, so the next person on a shared computer never
 * opens it.
 */
function userSession(endpoint: string, getToken: () => string | Promise<string>) {
  const sessionKey = `melony:session:${endpoint}`
  let token: string | undefined
  let pending: Promise<string> | null = null

  const freshToken = () => {
    pending ??= Promise.resolve()
      .then(getToken)
      .then((value) => {
        if (!value) throw new Error(SIGN_IN)
        token = value
        return value
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  const send = async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await withToken(input, init, token ?? (await freshToken()))
    if (response.status !== 401) return response
    return withToken(input, init, await freshToken())
  }

  return {
    fetch: friendlyErrors(send),
    lastSession: () => read(tabStorage, sessionKey),
    rememberSession: (sessionId: string | undefined) => write(tabStorage, sessionKey, sessionId),
  }
}

/** A token from a URL on the page's own site, which gets the site's cookies. */
function tokenFromUrl(url: string) {
  return async () => {
    const response = await fetch(url, { method: "POST", credentials: "same-origin", cache: "no-store" })
    if (response.status === 401 || response.status === 403) throw new Error(SIGN_IN)
    if (!response.ok) throw new Error(await errorText(response))
    const { token } = (await response.json()) as { token?: string }
    if (!token) throw new Error(SIGN_IN)
    return token
  }
}

/**
 * The anonymous visitor's token and last chat, kept in this website's
 * localStorage. A 401 (expired or revoked token) gets a fresh token, once.
 */
function visitorSession(endpoint: string) {
  const tokenKey = `melony:token:${endpoint}`
  const sessionKey = `melony:session:${endpoint}`
  let pending: Promise<string> | null = null

  let memoryToken = read(siteStorage, tokenKey)

  const freshToken = () => {
    pending ??= (async () => {
      const response = await fetch(`${endpoint}/token`, { method: "POST", credentials: "omit" })
      if (!response.ok) throw new Error(await errorText(response))
      const { token } = (await response.json()) as { token: string }
      memoryToken = token
      write(siteStorage, tokenKey, token)
      return token
    })().finally(() => {
      pending = null
    })
    return pending
  }

  const send = async (input: RequestInfo | URL, init?: RequestInit) => {
    const token = memoryToken ?? (await freshToken())
    const response = await withToken(input, init, token)
    if (response.status !== 401) return response
    // Expired or revoked: start over as a new visitor. Old chats belong to the old token.
    write(siteStorage, sessionKey, undefined)
    return withToken(input, init, await freshToken())
  }

  return {
    fetch: friendlyErrors(send),
    lastSession: () => read(siteStorage, sessionKey),
    rememberSession: (sessionId: string | undefined) => write(siteStorage, sessionKey, sessionId),
  }
}

const UNREACHABLE = "This chat isn’t available on this website right now."
const SIGN_IN = "Sign in to chat."

function withToken(input: RequestInfo | URL, init: RequestInit | undefined, token: string) {
  const headers = new Headers(init?.headers)
  headers.set("authorization", `Bearer ${token}`)
  return fetch(input, { ...init, headers, credentials: "omit" })
}

function friendlyErrors(send: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      return await send(input, init)
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error
      // A site that isn't allowed gets no CORS headers, so the browser reports only a
      // network error. Offline looks the same.
      if (error instanceof TypeError) throw new Error(UNREACHABLE)
      throw error
    }
  }
}

function read(storage: () => Storage, key: string) {
  try {
    return storage().getItem(key) || undefined
  } catch {
    return undefined
  }
}

function write(storage: () => Storage, key: string, value: string | undefined) {
  try {
    if (value) storage().setItem(key, value)
    else storage().removeItem(key)
  } catch {
    // Storage can be blocked; the chat still works for this page view.
  }
}

const siteStorage = () => window.localStorage
const tabStorage = () => window.sessionStorage

async function errorText(response: Response) {
  try {
    const body = (await response.json()) as { error?: string }
    if (body.error) return body.error
  } catch {
    // Not JSON.
  }
  return "The chat is not available right now."
}

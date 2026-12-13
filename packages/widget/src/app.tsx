import { MelonyChat } from "@melony/react"
import styles from "@melony/react/styles.css?inline"
import { createRoot } from "react-dom/client"

// The chat panel. The loader (embed/v1.js) calls mount() on first open, with
// the shadow root it drew the launcher in. Everything renders inside that root.

type MountConfig = {
  endpoint: string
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

  const visitor = visitorSession(config.endpoint)
  createRoot(container).render(
    <MelonyChat
      endpoint={config.endpoint}
      fetch={visitor.fetch}
      credentials="omit"
      title={config.title}
      subtitle={config.subtitle || undefined}
      initialSessionId={visitor.lastSession()}
      onSessionChange={visitor.rememberSession}
    />,
  )
}

const PANEL_CSS = `
.melony-widget { height: 100%; display: flex; flex-direction: column; }
.melony-widget > .melony { flex: 1; min-height: 0; height: 100%; border: 0; border-radius: 0; }
`

/**
 * The anonymous visitor's token and last chat, kept in this website's
 * localStorage. A 401 (expired or revoked token) gets a fresh token, once.
 */
function visitorSession(endpoint: string) {
  const tokenKey = `melony:token:${endpoint}`
  const sessionKey = `melony:session:${endpoint}`
  let pending: Promise<string> | null = null

  const read = (key: string) => {
    try {
      return localStorage.getItem(key) || undefined
    } catch {
      return undefined
    }
  }
  const write = (key: string, value: string | undefined) => {
    try {
      if (value) localStorage.setItem(key, value)
      else localStorage.removeItem(key)
    } catch {
      // Storage can be blocked; the chat still works for this page view.
    }
  }

  let memoryToken = read(tokenKey)

  const freshToken = () => {
    pending ??= (async () => {
      const response = await fetch(`${endpoint}/token`, { method: "POST", credentials: "omit" })
      if (!response.ok) throw new Error(await errorText(response))
      const { token } = (await response.json()) as { token: string }
      memoryToken = token
      write(tokenKey, token)
      return token
    })().finally(() => {
      pending = null
    })
    return pending
  }

  const withToken = async (input: RequestInfo | URL, init: RequestInit | undefined, token: string) => {
    const headers = new Headers(init?.headers)
    headers.set("authorization", `Bearer ${token}`)
    return fetch(input, { ...init, headers, credentials: "omit" })
  }

  const send = async (input: RequestInfo | URL, init?: RequestInit) => {
    const token = memoryToken ?? (await freshToken())
    const response = await withToken(input, init, token)
    if (response.status !== 401) return response
    // Expired or revoked: start over as a new visitor. Old chats belong to the old token.
    write(sessionKey, undefined)
    return withToken(input, init, await freshToken())
  }

  return {
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      try {
        return await send(input, init)
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error
        // A site that isn't allowed gets no CORS headers, so the browser reports only a
        // network error. Offline looks the same.
        if (error instanceof TypeError) throw new Error(UNREACHABLE)
        throw error
      }
    },
    lastSession: () => read(sessionKey),
    rememberSession: (sessionId: string | undefined) => write(sessionKey, sessionId),
  }
}

const UNREACHABLE = "This chat isn’t available on this website right now."

async function errorText(response: Response) {
  try {
    const body = (await response.json()) as { error?: string }
    if (body.error) return body.error
  } catch {
    // Not JSON.
  }
  return "The chat is not available right now."
}

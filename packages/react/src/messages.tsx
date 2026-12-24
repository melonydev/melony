import { Component, memo, type ComponentType, type ReactNode } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import type { ToolCall } from "@melony/core"
import { AlertIcon, ChevronIcon, FileIcon } from "./icons.js"
import { useTranslate } from "./translate.js"
import type { ChatMessage } from "./use-chat.js"

/** What a widget component gets. `data` is its tool's result, as the agent got it. */
export type WidgetProps<Data = unknown> = {
  data: Data
  /** Sends text as the user's next message. Does nothing while a reply is coming. */
  send: (text: string) => void
  /** True while this widget's reply is the last message, e.g. to hide suggestions once the user answers. */
  latest: boolean
}

/** Your components, by the `widget` name a server tool gives. */
export type Widgets = Record<string, ComponentType<WidgetProps<any>>>

/** Shown beside the dots: a running tool's label first, then "Thinking", then "Working". */
export type StatusText = { working?: string; thinking?: string }

export function ChatMessages({
  messages,
  isWaiting,
  activity,
  thinking = false,
  statusText,
  agentName,
  widgets,
  send,
}: {
  messages: ChatMessage[]
  isWaiting: boolean
  /** A running tool's label. */
  activity?: string
  /** The platform says the model is reasoning. */
  thinking?: boolean
  statusText?: StatusText
  agentName: string
  /** Components for widget tools, by name. A widget with no component here is not shown. */
  widgets?: Widgets
  /** Lets widgets send a message, usually `chat.send`. */
  send?: (text: string) => void
}) {
  const t = useTranslate()
  return (
    <div className="melony-messages">
      {messages.map((message, index) =>
        message.role === "user" ? (
          <div key={message.id} className="melony-user melony-rise">
            <h3 className="melony-sr-only">{t("You said:")}</h3>
            {message.attachments?.length ? (
              <ul className="melony-files melony-user-files" aria-label={t("Attached files")}>
                {message.attachments.map((file, i) => (
                  <li key={`${file.name}-${i}`} className="melony-file">
                    <FileIcon />
                    <span className="melony-file-name">{file.name}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {message.content ? <div className="melony-user-bubble">{message.content}</div> : null}
          </div>
        ) : (
          <AssistantMessage
            key={message.id}
            message={message}
            agentName={agentName}
            isStreaming={isWaiting && index === messages.length - 1}
            latest={index === messages.length - 1}
            widgets={widgets}
            send={send}
          />
        ),
      )}
      {isWaiting ? (
        <div className="melony-dots melony-rise" role="status">
          <span />
          <span />
          <span />
          <span className="melony-activity">
            {activity || (thinking ? (statusText?.thinking ?? t("Thinking")) : (statusText?.working ?? t("Working")))}
          </span>
        </div>
      ) : null}
    </div>
  )
}

function AssistantMessage({
  message,
  agentName,
  isStreaming,
  latest,
  widgets,
  send,
}: {
  message: ChatMessage
  agentName: string
  isStreaming: boolean
  latest: boolean
  widgets?: Widgets
  send?: (text: string) => void
}) {
  const t = useTranslate()
  const tools = new Map((message.tools ?? []).map((tool) => [tool.callId, tool]))
  const parts = message.parts?.length
    ? message.parts
    : message.content
      ? [{ type: "text" as const, id: message.id, text: message.content }]
      : []

  return (
    <div className="melony-assistant" aria-busy={isStreaming || undefined}>
      <h3 className="melony-sr-only">{t("{name} said:", { name: agentName })}</h3>
      {parts.map((part, index) => {
        if (part.type === "thought") {
          return part.thought.trim() ? (
            <details key={`thought:${part.id ?? index}`} className="melony-disclosure melony-rise">
              <summary>
                <ChevronIcon />
                <span>{t(isStreaming ? "Thinking…" : "Thought summary")}</span>
              </summary>
              <div className="melony-disclosure-body melony-pre">{part.thought}</div>
            </details>
          ) : null
        }
        if (part.type === "tool") {
          const tool = tools.get(part.callId)
          return tool ? <ToolCallBlock key={`tool:${part.callId}`} tool={tool} /> : null
        }
        if (part.type === "widget") {
          const Widget = widgets?.[part.name]
          return Widget ? (
            <div key={`widget:${part.callId}`} className="melony-widget melony-rise">
              <WidgetBoundary>
                <Widget data={part.data} send={send ?? noop} latest={latest} />
              </WidgetBoundary>
            </div>
          ) : null
        }
        return part.text.trim() ? <MarkdownText key={`text:${part.id ?? index}`} text={part.text} /> : null
      })}
      {message.error ? (
        <div role="alert" className="melony-error melony-rise">
          <AlertIcon />
          <span>{t(message.error)}</span>
        </div>
      ) : null}
    </div>
  )
}

const noop = () => {}

/** A widget that throws (say, on an old chat's data) shows nothing instead of breaking the chat. */
class WidgetBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    return this.state.failed ? null : this.props.children
  }
}

const MarkdownText = memo(function MarkdownText({ text }: { text: string }) {
  return (
    <div className="melony-markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, children, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer">
              {children === props.href ? shortLink(String(children)) : children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
})

/** A bare link shows its file name, or else its host, instead of the whole address. */
function shortLink(href: string) {
  try {
    const url = new URL(href)
    const file = decodeURIComponent(url.pathname.split("/").pop() ?? "")
    return file.includes(".") ? file : url.hostname
  } catch {
    return href
  }
}

function ToolCallBlock({ tool }: { tool: ToolCall }) {
  const t = useTranslate()
  const failed = tool.status === "failed" || Boolean(tool.error)
  const label = t(failed ? "Failed" : tool.status === "in_progress" ? "Running" : "Done")
  const input = format(tool.arguments)
  const output = format(tool.output)
  return (
    <details className="melony-disclosure melony-tool melony-rise">
      <summary aria-label={`${tool.name || "tool"}, ${label}`}>
        <ChevronIcon />
        <span className="melony-tool-name">{tool.name || "tool"}</span>
        <span className="melony-tool-status" data-failed={failed || undefined}>
          {label}
        </span>
      </summary>
      <div className="melony-disclosure-body">
        {input ? <Payload label={t("Input")} value={input} /> : null}
        {failed && tool.error ? <Payload label={t("Error")} value={tool.error} /> : null}
        {output && !(failed && output === tool.error) ? <Payload label={t("Result")} value={output} /> : null}
      </div>
    </details>
  )
}

function Payload({ label, value }: { label: string; value: string }) {
  return (
    <div className="melony-payload">
      <div className="melony-payload-label">{label}</div>
      <pre>{value}</pre>
    </div>
  )
}

function format(value: unknown) {
  if (value === undefined || value === null || value === "") return ""
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2)
    } catch {
      return value
    }
  }
  return JSON.stringify(value, null, 2)
}

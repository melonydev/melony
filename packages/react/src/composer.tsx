import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { ArrowUpIcon, StopIcon } from "./icons.js"
import type { ChatStatus } from "./use-chat.js"

const MAX_HEIGHT = 240

export function Composer({
  onSubmit,
  onStop,
  status,
  placeholder = "Message",
  disabled = false,
  autoFocus = false,
  hint,
}: {
  onSubmit: (text: string) => void
  onStop: () => void
  status: ChatStatus
  placeholder?: string
  disabled?: boolean
  autoFocus?: boolean
  hint?: ReactNode
}) {
  const id = useId()
  const [value, setValue] = useState("")
  const textarea = useRef<HTMLTextAreaElement | null>(null)
  const isBusy = status !== "ready"
  const canSend = !disabled && !isBusy && value.trim().length > 0

  // Grow with the text up to MAX_HEIGHT, then scroll.
  useLayoutEffect(() => {
    const node = textarea.current
    if (!node) return
    node.style.height = "auto"
    node.style.height = `${Math.min(node.scrollHeight, MAX_HEIGHT)}px`
  }, [value])

  const submit = () => {
    if (!canSend) return
    onSubmit(value.trim())
    setValue("")
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }

  return (
    <div className="melony-composer">
      <form
        className="melony-composer-box"
        data-disabled={disabled || undefined}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
        onClick={() => textarea.current?.focus()}
      >
        <label htmlFor={id} className="melony-sr-only">
          {placeholder}
        </label>
        <textarea
          id={id}
          ref={textarea}
          value={value}
          rows={1}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <div className="melony-composer-actions">
          {isBusy ? (
            <button type="button" className="melony-send" onClick={onStop} aria-label="Stop" title="Stop">
              <StopIcon />
            </button>
          ) : (
            <button type="submit" className="melony-send" disabled={!canSend} aria-label="Send" title="Send">
              <ArrowUpIcon />
            </button>
          )}
        </div>
      </form>
      {hint ? (
        <p id={`${id}-hint`} className="melony-hint">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

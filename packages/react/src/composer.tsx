import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react"
import { type AttachmentUpload, DEFAULT_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from "@melony/core"
import { ArrowUpIcon, CloseIcon, FileIcon, PaperclipIcon, StopIcon } from "./icons.js"
import { useTranslate } from "./translate.js"
import type { ChatStatus } from "./use-chat.js"

const MAX_HEIGHT = 240

/**
 * Lets users attach files. Match the server's `attachments` option, e.g.
 * `{ accept: ATTACHMENT_TYPES.anthropic }`, or the types its `store` keeps;
 * the server checks every file again.
 */
export type ComposerAttachments = {
  /** Media types the picker offers. */
  accept: readonly string[]
  /** Size cap for one file, in bytes. Default 5 MB. */
  maxBytes?: number
}

// Browsers often leave these types empty (or call a CSV an Excel file).
const EXTENSION_TYPES: Record<string, string> = {
  txt: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  markdown: "text/markdown",
  json: "application/json",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

export function Composer({
  onSubmit,
  onStop,
  status,
  placeholder: givenPlaceholder,
  disabled = false,
  autoFocus = false,
  hint,
  attachments,
}: {
  onSubmit: (text: string, attachments: AttachmentUpload[]) => void
  onStop: () => void
  status: ChatStatus
  placeholder?: string
  disabled?: boolean
  autoFocus?: boolean
  hint?: ReactNode
  attachments?: ComposerAttachments
}) {
  const t = useTranslate()
  const placeholder = givenPlaceholder ?? t("Message")
  const id = useId()
  const [value, setValue] = useState("")
  const [files, setFiles] = useState<AttachmentUpload[]>([])
  const [reading, setReading] = useState(0)
  const [fileError, setFileError] = useState<string>()
  const textarea = useRef<HTMLTextAreaElement | null>(null)
  const picker = useRef<HTMLInputElement | null>(null)
  const isBusy = status !== "ready"
  const canSend = !disabled && !isBusy && !reading && (value.trim().length > 0 || files.length > 0)

  // Grow with the text up to MAX_HEIGHT, then scroll.
  useLayoutEffect(() => {
    const node = textarea.current
    if (!node) return
    node.style.height = "auto"
    node.style.height = `${Math.min(node.scrollHeight, MAX_HEIGHT)}px`
  }, [value])

  const submit = () => {
    if (!canSend) return
    onSubmit(value.trim(), files)
    setValue("")
    setFiles([])
    setFileError(undefined)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }

  const addFiles = async (list: FileList | File[]) => {
    if (!attachments) return
    const maxBytes = attachments.maxBytes ?? DEFAULT_ATTACHMENT_BYTES
    const room = MAX_ATTACHMENTS - files.length
    const chosen = [...list]
    const problems: string[] = []
    if (chosen.length > room) problems.push(t("Attach up to {count} files.", { count: String(MAX_ATTACHMENTS) }))

    const accepted = chosen.slice(0, Math.max(room, 0)).filter((file) => {
      if (!attachments.accept.includes(mediaType(file, attachments.accept))) {
        problems.push(t("{name}: this file type is not supported.", { name: file.name }))
        return false
      }
      if (!file.size) {
        problems.push(t("{name} is empty.", { name: file.name }))
        return false
      }
      if (file.size > maxBytes) {
        problems.push(t("{name} is larger than {size} MB.", { name: file.name, size: String(Math.round(maxBytes / (1024 * 1024))) }))
        return false
      }
      return true
    })
    setFileError(problems[0])
    if (!accepted.length) return

    setReading((count) => count + 1)
    try {
      const read = await Promise.all(
        accepted.map(async (file) => ({
          name: file.name,
          mediaType: mediaType(file, attachments.accept),
          data: await base64(file),
        })),
      )
      setFiles((current) => [...current, ...read].slice(0, MAX_ATTACHMENTS))
    } catch {
      setFileError(t("A file could not be read."))
    } finally {
      setReading((count) => count - 1)
    }
  }

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!attachments || !event.clipboardData.files.length) return
    event.preventDefault()
    void addFiles(event.clipboardData.files)
  }

  const onDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!attachments || !event.dataTransfer.files.length) return
    event.preventDefault()
    void addFiles(event.dataTransfer.files)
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
        onDragOver={attachments ? (event) => event.preventDefault() : undefined}
        onDrop={onDrop}
      >
        {files.length ? (
          <ul className="melony-files" aria-label={t("Attached files")}>
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`} className="melony-file">
                <FileIcon />
                <span className="melony-file-name">{file.name}</span>
                <button
                  type="button"
                  className="melony-file-remove"
                  aria-label={t("Remove {name}", { name: file.name })}
                  onClick={(event) => {
                    event.stopPropagation()
                    setFiles((current) => current.filter((_, i) => i !== index))
                  }}
                >
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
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
          onPaste={onPaste}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <div className="melony-composer-actions">
          {attachments ? (
            <>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                accept={acceptAttribute(attachments.accept)}
                onChange={(event) => {
                  if (event.target.files) void addFiles(event.target.files)
                  event.target.value = ""
                }}
              />
              <button
                type="button"
                className="melony-attach"
                disabled={disabled || files.length >= MAX_ATTACHMENTS}
                onClick={(event) => {
                  event.stopPropagation()
                  picker.current?.click()
                }}
                aria-label={t("Attach files")}
                title={t("Attach files")}
              >
                <PaperclipIcon />
              </button>
            </>
          ) : null}
          {isBusy ? (
            <button type="button" className="melony-send" onClick={onStop} aria-label={t("Stop")} title={t("Stop")}>
              <StopIcon />
            </button>
          ) : (
            <button type="submit" className="melony-send" disabled={!canSend} aria-label={t("Send")} title={t("Send")}>
              <ArrowUpIcon />
            </button>
          )}
        </div>
      </form>
      {fileError ? (
        <p className="melony-file-error" role="alert">
          {fileError}
        </p>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="melony-hint">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/** The file's type, or one taken from its extension when the browser's isn't accepted. */
function mediaType(file: File, accept: readonly string[]) {
  if (accept.includes(file.type)) return file.type
  const extension = file.name.split(".").pop()?.toLowerCase() ?? ""
  return EXTENSION_TYPES[extension] ?? file.type
}

function acceptAttribute(accept: readonly string[]) {
  const extensions = Object.entries(EXTENSION_TYPES)
    .filter(([, type]) => accept.includes(type))
    .map(([extension]) => `.${extension}`)
  return [...accept, ...extensions].join(",")
}

function base64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = String(reader.result)
      resolve(url.slice(url.indexOf(",") + 1))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

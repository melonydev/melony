import {
  ATTACHMENT_TYPES,
  type Attachment,
  type AttachmentUpload,
  DEFAULT_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  type Platform,
  TEXT_ATTACHMENT_TYPES,
  type User,
} from "@melony/core"
import type { Logger } from "./redact.js"

/**
 * Files users may attach to a message. They pass through this server in memory
 * on their way to the platform, or to your own storage with `store`. Melony never stores them.
 */
export type AttachmentOptions<U extends User = User> = {
  /**
   * Media types to accept. Defaults to all the platform takes (`ATTACHMENT_TYPES`).
   * With `store`, any type: the files you keep never reach the platform.
   */
  types?: readonly string[]
  /** Size cap for one file, in bytes. Default 5 MB. */
  maxBytes?: number
  /**
   * Keep a file in your own storage instead of sending it to the model. Runs in
   * this process with the signed-in user. Return a reference your tools
   * understand (e.g. an invoice ID): the agent gets the file's name, type and
   * that reference, never its bytes. Return undefined to send the file as usual.
   */
  store?: (file: FileToStore, context: { user: U; signal: AbortSignal }) => string | undefined | Promise<string | undefined>
}

/** A file handed to `attachments.store`, already checked. */
export type FileToStore = { name: string; mediaType: string; bytes: Uint8Array }

/** A file kept in the customer's storage: the agent gets this reference instead of the bytes. */
export type StoredAttachment = Attachment & { ref: string }

/** What the server checks in every file the browser sends. */
export type FileChecks = { types: ReadonlySet<string>; maxBytes: number }

export type AttachmentRules<U extends User = User> = FileChecks & {
  /** What the platform can take inline. */
  platformTypes: ReadonlySet<string>
  store?: AttachmentOptions<U>["store"]
}

export function attachmentRules<U extends User>(
  option: true | AttachmentOptions<U> | undefined,
  platform: Platform,
): AttachmentRules<U> | null {
  if (!option) return null
  const supported = ATTACHMENT_TYPES[platform] ?? []
  const types = option === true || !option.types ? supported : option.types
  const store = option === true ? undefined : option.store
  const unsupported = types.filter((type) => !supported.includes(type))
  if (unsupported.length && !store) {
    throw new Error(`createMelony: ${platform} agents cannot take ${unsupported.join(", ")} attachments.`)
  }
  const maxBytes = (option !== true && option.maxBytes) || DEFAULT_ATTACHMENT_BYTES
  if (!(maxBytes > 0)) throw new Error("createMelony: attachments.maxBytes must be positive.")
  return { types: new Set(types), maxBytes, platformTypes: new Set(supported), store }
}

/**
 * Hands each file to `store`, if set. A file it keeps becomes a reference; a file
 * it returns undefined for goes to the platform, which must be able to read it.
 */
export async function storeAttachments<U extends User>(
  files: AttachmentUpload[],
  rules: AttachmentRules<U> | null,
  context: { user: U; signal: AbortSignal; log: Logger },
): Promise<(AttachmentUpload | StoredAttachment)[]> {
  const store = rules?.store
  if (!store) return files
  const result: (AttachmentUpload | StoredAttachment)[] = []
  for (const file of files) {
    let ref: unknown
    try {
      ref = await store({ name: file.name, mediaType: file.mediaType, bytes: decode(file.data) }, context)
    } catch (error) {
      context.log("attachments.store failed", error instanceof Error ? error.message : String(error))
      throw new RequestError(`${file.name} could not be saved. Try again.`, 502)
    }
    if (ref === undefined || ref === null) {
      if (!rules.platformTypes.has(file.mediaType)) {
        throw new RequestError(`${file.name}: this file type is not supported here.`, 415)
      }
      result.push(file)
      continue
    }
    const clean = typeof ref === "string" ? cleanName(ref) : ""
    if (!clean) {
      context.log("attachments.store failed", "store must return a non-empty string or undefined")
      throw new RequestError(`${file.name} could not be saved. Try again.`, 502)
    }
    result.push({ name: file.name, mediaType: file.mediaType, ref: clean })
  }
  return result
}

export function isStored(file: AttachmentUpload | StoredAttachment): file is StoredAttachment {
  return "ref" in file
}

/** What the agent reads in place of a stored file. History turns it back into the file. */
export function storedNote(file: StoredAttachment) {
  return `<attachment name="${file.name}" type="${file.mediaType}" ref="${file.ref}"/>`
}

const STORED_NOTE = /^<attachment name="([^"]*)" type="([^"]*)" ref="[^"]*"\/>$/

/** The file a stored-file note stands for, or null for ordinary text. */
export function readStoredNote(text: string): Attachment | null {
  const match = STORED_NOTE.exec(text.trim())
  return match ? { name: match[1]!, mediaType: match[2]! } : null
}

/** The most bytes a message request may have, so a huge body is refused before it is read. */
export function bodyLimit(maxMessageLength: number, rules: { maxBytes: number } | null) {
  // JSON escapes can take 6 bytes per character.
  const text = maxMessageLength * 6 + 1024
  if (!rules) return text
  return text + MAX_ATTACHMENTS * (Math.ceil(rules.maxBytes / 3) * 4 + 1024)
}

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** Reads a JSON body, refusing it once it passes `limit` bytes. */
export async function readJsonBody(request: Request, limit: number): Promise<unknown> {
  const tooLarge = new RequestError("That message is too large.", 413)
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge
  if (!request.body) return null
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel().catch(() => {})
      throw tooLarge
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  } catch {
    return null
  }
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** Checks the files a browser sent. Throws a RequestError with a message written for users. */
export function readAttachments(value: unknown, rules: FileChecks | null): AttachmentUpload[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new RequestError("Those files could not be read.", 400)
  if (!value.length) return []
  if (!rules) throw new RequestError("This chat does not take files.", 400)
  if (value.length > MAX_ATTACHMENTS) throw new RequestError(`Attach up to ${MAX_ATTACHMENTS} files.`, 400)

  return value.map((item): AttachmentUpload => {
    const record = (item ?? {}) as Record<string, unknown>
    const { mediaType, data } = record
    const name = typeof record.name === "string" ? cleanName(record.name) : ""
    if (!name || typeof mediaType !== "string" || typeof data !== "string" || !data || data.length % 4 !== 0 || !BASE64.test(data)) {
      throw new RequestError("A file could not be read.", 400)
    }
    if (!rules.types.has(mediaType)) {
      throw new RequestError(`${name}: this file type is not supported here.`, 415)
    }
    if (decodedSize(data) > rules.maxBytes) {
      throw new RequestError(`${name} is too large. The limit is ${fileSize(rules.maxBytes)} per file.`, 413)
    }
    if (isTextAttachment(mediaType) && attachmentText(data) === null) {
      throw new RequestError(`${name} is not readable text.`, 400)
    }
    return { name, mediaType, data }
  })
}

export function isTextAttachment(mediaType: string) {
  return TEXT_ATTACHMENT_TYPES.includes(mediaType)
}

/** A text file's contents, or null when it is not UTF-8. */
export function attachmentText(data: string): string | null {
  try {
    const binary = atob(data)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

function decode(data: string) {
  return Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
}

function decodedSize(data: string) {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0
  return (data.length / 4) * 3 - padding
}

/** File names and references show in the chat and in prompts: no control characters, quotes or angle brackets. */
function cleanName(name: string) {
  // oxlint-disable-next-line no-control-regex -- stripping control characters is the point
  return name.replace(/[\u0000-\u001f\u007f"<>]/g, "").trim().slice(0, 200)
}

function fileSize(bytes: number) {
  const [value, unit] = bytes >= 1024 * 1024 ? [bytes / (1024 * 1024), "MB"] : bytes >= 1024 ? [bytes / 1024, "KB"] : [bytes, "bytes"]
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit}`
}

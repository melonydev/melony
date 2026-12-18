import {
  ATTACHMENT_TYPES,
  type AttachmentUpload,
  DEFAULT_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  type Platform,
  TEXT_ATTACHMENT_TYPES,
} from "@melony/core"

/**
 * Files users may attach to a message. They pass through this server in memory
 * on their way to the platform; Melony never stores them.
 */
export type AttachmentOptions = {
  /** Media types to accept. Defaults to all the platform takes (`ATTACHMENT_TYPES`). */
  types?: readonly string[]
  /** Size cap for one file, in bytes. Default 5 MB. */
  maxBytes?: number
}

export type AttachmentRules = { types: ReadonlySet<string>; maxBytes: number }

export function attachmentRules(
  option: true | AttachmentOptions | undefined,
  platform: Platform,
): AttachmentRules | null {
  if (!option) return null
  const supported = ATTACHMENT_TYPES[platform] ?? []
  const types = option === true || !option.types ? supported : option.types
  const unsupported = types.filter((type) => !supported.includes(type))
  if (unsupported.length) {
    throw new Error(`createMelony: ${platform} agents cannot take ${unsupported.join(", ")} attachments.`)
  }
  const maxBytes = (option !== true && option.maxBytes) || DEFAULT_ATTACHMENT_BYTES
  if (!(maxBytes > 0)) throw new Error("createMelony: attachments.maxBytes must be positive.")
  return { types: new Set(types), maxBytes }
}

/** The most bytes a message request may have, so a huge body is refused before it is read. */
export function bodyLimit(maxMessageLength: number, rules: AttachmentRules | null) {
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
export function readAttachments(value: unknown, rules: AttachmentRules | null): AttachmentUpload[] {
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

function decodedSize(data: string) {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0
  return (data.length / 4) * 3 - padding
}

/** File names show in the chat and in prompts: no control characters, quotes or angle brackets. */
function cleanName(name: string) {
  // oxlint-disable-next-line no-control-regex -- stripping control characters is the point
  return name.replace(/[\u0000-\u001f\u007f"<>]/g, "").trim().slice(0, 200)
}

function fileSize(bytes: number) {
  const [value, unit] = bytes >= 1024 * 1024 ? [bytes / (1024 * 1024), "MB"] : bytes >= 1024 ? [bytes / 1024, "KB"] : [bytes, "bytes"]
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit}`
}

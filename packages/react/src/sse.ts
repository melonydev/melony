import type { MelonyEvent } from "@melony/core"

export async function readSse(response: Response, onEvent: (event: MelonyEvent) => void) {
  if (!response.body) throw new Error("The server sent an empty stream.")

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n")

      let separator
      while ((separator = buffer.indexOf("\n\n")) !== -1) {
        const event = parseEvent(buffer.slice(0, separator))
        buffer = buffer.slice(separator + 2)
        if (event) onEvent(event)
      }
    }
    const event = buffer.trim() ? parseEvent(buffer) : null
    if (event) onEvent(event)
  } finally {
    reader.releaseLock()
  }
}

function parseEvent(block: string): MelonyEvent | null {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("\n")
  if (!data) return null
  try {
    return JSON.parse(data) as MelonyEvent
  } catch {
    return null
  }
}

export async function readError(response: Response) {
  try {
    const body = (await response.json()) as { error?: string }
    return body.error || response.statusText
  } catch {
    return response.statusText || "The request failed."
  }
}

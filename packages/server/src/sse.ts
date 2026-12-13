import type { MelonyEvent } from "@melony/core"

const encoder = new TextEncoder()

/**
 * Stream events as SSE. When the client goes away the iterator is closed and
 * `controller` aborts, which stops the platform stream and any running tool.
 */
export function sseResponse(events: AsyncGenerator<MelonyEvent>, controller: AbortController): Response {
  const body = new ReadableStream<Uint8Array>({
    async pull(stream) {
      try {
        const next = await events.next()
        if (next.done) {
          stream.close()
          return
        }
        stream.enqueue(encoder.encode(`data: ${JSON.stringify(next.value)}\n\n`))
      } catch (error) {
        stream.error(error)
      }
    },
    async cancel() {
      controller.abort()
      await events.return(undefined)
    },
  })

  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  })
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  })
}

import type Anthropic from "@anthropic-ai/sdk"

type Event = Record<string, unknown> & { type: string }
type Script = (sent: Event, push: (event: Event) => void) => void

/**
 * A minimal stand-in for the Managed Agents client. `script` sees every event
 * the SDK sends and may push stream events in response, like the platform.
 */
export function fakeAnthropic(script: Script) {
  const sent: Event[] = []
  const history: Event[] = []
  const created: Record<string, unknown>[] = []
  let sessionCount = 0
  let queue: Event[] = []
  let wake: (() => void) | null = null
  let streamController: AbortController | null = null

  const push = (event: Event) => {
    history.push(event)
    queue.push(event)
    wake?.()
  }

  const client = {
    beta: {
      sessions: {
        create: async (params: Record<string, unknown>) => {
          created.push(params)
          return { id: `sesn_${++sessionCount}` }
        },
        events: {
          stream: async () => {
            const controller = new AbortController()
            streamController = controller
            queue = []
            const iterator = async function* () {
              while (!controller.signal.aborted) {
                if (queue.length) {
                  yield queue.shift()!
                  continue
                }
                await new Promise<void>((resolve) => {
                  wake = resolve
                  controller.signal.addEventListener("abort", () => resolve(), { once: true })
                })
                wake = null
              }
            }
            return Object.assign(iterator(), { controller })
          },
          send: async (_sessionId: string, body: { events: Event[] }) => {
            for (const event of body.events) {
              sent.push(event)
              if (event.type === "user.message") history.push({ ...event, id: `evt_u${sent.length}` })
              queueMicrotask(() => script(event, push))
            }
            return {}
          },
          list: async function* () {
            yield* history
          },
        },
      },
    },
  }

  return {
    client: client as unknown as Anthropic,
    sent,
    created,
    abortStream: () => streamController?.abort(),
  }
}

export const idle = (stopReason: Event): Event => ({
  type: "session.status_idle",
  id: `idle_${Math.random()}`,
  processed_at: new Date().toISOString(),
  stop_reason: stopReason,
  stop_details: null,
})

export const agentMessage = (id: string, text: string): Event => ({
  type: "agent.message",
  id,
  processed_at: new Date().toISOString(),
  content: [{ type: "text", text }],
})

export async function readSse(response: Response) {
  const text = await response.text()
  return text
    .split("\n\n")
    .filter((block) => block.startsWith("data: "))
    .map((block) => JSON.parse(block.slice(6)) as Event)
}

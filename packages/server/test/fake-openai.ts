import type OpenAI from "openai"

type Event = Record<string, unknown> & { type: string }
type Script = (sent: Event, push: (event: Event) => void) => void

/**
 * A minimal stand-in for the OpenAI Agents API client. `script` sees every
 * input event the SDK sends and may push stream events in response.
 */
export function fakeOpenAI(script: Script) {
  const sent: Event[] = []
  const items: Event[] = []
  let sessionCount = 0
  let queue: Event[] = []
  let wake: (() => void) | null = null

  const push = (event: Event) => {
    if (event.type === "agent.session.turn.item.done") items.push(event.item as Event)
    queue.push(event)
    wake?.()
  }

  const client = {
    beta: {
      agents: {
        sessions: {
          create: async () => ({ id: `session_${++sessionCount}` }),
          events: {
            stream: async () => {
              const controller = new AbortController()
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
            create: async (_sessionId: string, body: { events: Event[] }) => {
              for (const event of body.events) {
                sent.push(event)
                if (event.type === "agent.session.input.message") {
                  const input = event.input as { role: string; content: unknown }[]
                  items.push({ type: "message", id: `msg_u${sent.length}`, role: "user", content: input[0]!.content })
                }
                queueMicrotask(() => script(event, push))
              }
            },
          },
          items: {
            list: async function* () {
              yield* items
            },
          },
        },
      },
    },
  }

  return { client: client as unknown as OpenAI, sent }
}

export const requiresAction = (actions: Record<string, unknown>[]): Event => ({
  type: "agent.session.requires_action",
  event_id: `evt_${Math.random()}`,
  session: { id: "session_1", required_actions: actions },
})

export const itemDone = (item: Record<string, unknown>): Event => ({
  type: "agent.session.turn.item.done",
  item,
})

export const assistantText = (id: string, text: string): Event[] => [
  { type: "agent.session.turn.output_text.done", item_id: id, output_index: 0, content_index: 0, text },
  itemDone({ type: "message", id, role: "assistant", content: [{ type: "output_text", text }] }),
]

export const turnCompleted: Event = { type: "agent.session.turn.completed", turn: { id: "turn_1", subagent_id: null } }

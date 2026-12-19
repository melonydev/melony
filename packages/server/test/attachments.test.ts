import { describe, expect, it } from "vitest"
import { createAnthropicAdapter } from "../src/adapters/anthropic.js"
import { createOpenAIAdapter } from "../src/adapters/openai.js"
import { createMelony, type AttachmentOptions, visitors } from "../src/index.js"
import { agentMessage, fakeAnthropic, idle, readSse } from "./fake-anthropic.js"
import { assistantText, fakeOpenAI, turnCompleted } from "./fake-openai.js"

const base64 = (text: string) => Buffer.from(text).toString("base64")
const PNG = { name: "photo.png", mediaType: "image/png", data: base64("not really a png") }
const CSV = { name: "orders.csv", mediaType: "text/csv", data: base64("id,total\n1,20") }
const PDF = { name: "invoice.pdf", mediaType: "application/pdf", data: base64("%PDF-1.7") }
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
const XLSX = { name: "invoice-1234.xlsx", mediaType: XLSX_TYPE, data: base64("PK fake sheet") }

const auth = (request: Request) => {
  const id = request.headers.get("x-user")
  return id ? { id } : null
}

function call(handler: (request: Request) => Promise<Response>, method: string, path: string, body?: unknown) {
  return handler(
    new Request(`http://localhost/api${path}`, {
      method,
      headers: { "content-type": "application/json", "x-user": "alice" },
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
}

function anthropic(attachments?: true | AttachmentOptions) {
  const fake = fakeAnthropic((sent, push) => {
    if (sent.type !== "user.message") return
    push(agentMessage(`msg_${Math.random()}`, "Got it."))
    push(idle({ type: "end_turn" }))
  })
  const options = { agentId: "agent_1", apiKey: "sk-test", environmentId: "env_1" }
  const handler = createMelony({
    platform: "anthropic",
    ...options,
    auth,
    attachments,
    adapter: createAnthropicAdapter({ ...options, client: fake.client, log: () => {} }),
    log: () => {},
  }).handler()
  return { fake, handler }
}

function openai(attachments: true | AttachmentOptions = true) {
  const fake = fakeOpenAI((sent, push) => {
    if (sent.type !== "agent.session.input.message") return
    for (const event of assistantText("msg_1", "Got it.")) push(event)
    push(turnCompleted)
  })
  const handler = createMelony({
    platform: "openai",
    agentId: "agent_1",
    apiKey: "sk-test",
    auth,
    attachments,
    adapter: createOpenAIAdapter({ agentId: "agent_1", apiKey: "sk-test", client: fake.client, log: () => {} }),
    log: () => {},
  }).handler()
  return { fake, handler }
}

async function startChat(handler: (request: Request) => Promise<Response>, body: unknown) {
  const response = await call(handler, "POST", "/sessions", body)
  expect(response.status).toBe(200)
  const events = await readSse(response)
  return events.find((event) => event.type === "session")!.sessionId as string
}

describe("attachments on Anthropic", () => {
  it("sends files before the text, as image and document blocks", async () => {
    const { fake, handler } = anthropic(true)
    await startChat(handler, { message: "What's in these?", attachments: [PNG, CSV, PDF] })

    const message = fake.sent.find((event) => event.type === "user.message")!
    expect(message.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: PNG.data } },
      { type: "document", title: "orders.csv", source: { type: "text", media_type: "text/plain", data: "id,total\n1,20" } },
      { type: "document", title: "invoice.pdf", source: { type: "base64", media_type: "application/pdf", data: PDF.data } },
      { type: "text", text: "What's in these?" },
    ])
  })

  it("shows the files' names in history, and allows a message with files only", async () => {
    const { handler } = anthropic(true)
    const sessionId = await startChat(handler, { message: "", attachments: [PNG, PDF] })

    const list = await (await call(handler, "GET", "/sessions")).json()
    expect(list.sessions[0].title).toBe("photo.png, invoice.pdf")

    const read = await (await call(handler, "GET", `/sessions/${sessionId}`)).json()
    expect(read.messages[0]).toMatchObject({
      role: "user",
      content: "",
      attachments: [
        { name: "Image", mediaType: "image/png" },
        { name: "invoice.pdf", mediaType: "application/pdf" },
      ],
    })
  })
})

describe("attachments on OpenAI", () => {
  it("sends images as data URLs and text files as wrapped text, and reads both back", async () => {
    const { fake, handler } = openai()
    const sessionId = await startChat(handler, { message: "Summarize", attachments: [PNG, CSV] })

    const sent = fake.sent.find((event) => event.type === "agent.session.input.message")!
    const content = (sent.input as { content: unknown }[])[0]!.content
    expect(content).toEqual([
      { type: "input_image", image_url: `data:image/png;base64,${PNG.data}` },
      { type: "input_text", text: '<attachment name="orders.csv" type="text/csv">\nid,total\n1,20\n</attachment>' },
      { type: "input_text", text: "Summarize" },
    ])

    const read = await (await call(handler, "GET", `/sessions/${sessionId}`)).json()
    expect(read.messages[0]).toMatchObject({
      role: "user",
      content: "Summarize",
      attachments: [
        { name: "Image", mediaType: "image/png" },
        { name: "orders.csv", mediaType: "text/csv" },
      ],
    })
  })

  it("refuses PDFs, which OpenAI agent sessions cannot read", async () => {
    const { handler } = openai()
    const response = await call(handler, "POST", "/sessions", { message: "Hi", attachments: [PDF] })
    expect(response.status).toBe(415)
    expect(() =>
      createMelony({ platform: "openai", agentId: "a", apiKey: "k", auth, attachments: { types: ["application/pdf"] } }),
    ).toThrow(/cannot take application\/pdf/)
  })
})

describe("attachment checks", () => {
  it("refuses files when attachments are off", async () => {
    const { fake, handler } = anthropic()
    const response = await call(handler, "POST", "/sessions", { message: "Hi", attachments: [PNG] })
    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe("This chat does not take files.")
    expect(fake.sent).toHaveLength(0)
  })

  it("refuses types the customer did not allow, files over the cap, too many files and bad data", async () => {
    const { fake, handler } = anthropic({ types: ["image/png", "text/csv"], maxBytes: 10 })
    const post = (attachments: unknown[]) => call(handler, "POST", "/sessions", { message: "Hi", attachments })

    expect((await post([PDF])).status).toBe(415)
    const big = await post([{ ...PNG, data: base64("x".repeat(11)) }])
    expect(big.status).toBe(413)
    expect((await big.json()).error).toBe("photo.png is too large. The limit is 10 bytes per file.")
    expect((await post(Array(6).fill(CSV))).status).toBe(400)
    expect((await post([{ ...PNG, data: "not base64!" }])).status).toBe(400)
    expect((await post([{ ...CSV, data: Buffer.from([0xff, 0xfe]).toString("base64") }])).status).toBe(400)
    expect(fake.sent).toHaveLength(0)
  })

  it("cleans file names before they reach the platform", async () => {
    const { fake, handler } = anthropic(true)
    await startChat(handler, { message: "Hi", attachments: [{ ...PDF, name: 'a"<b>\nc.pdf' }] })
    const message = fake.sent.find((event) => event.type === "user.message")!
    expect((message.content as { title?: string }[])[0]!.title).toBe("abc.pdf")
  })

  it("refuses a body larger than the limit before reading it", async () => {
    const { handler } = anthropic(true)
    const response = await handler(
      new Request("http://localhost/api/sessions", {
        method: "POST",
        headers: { "content-type": "application/json", "x-user": "alice", "content-length": String(10 ** 9) },
        body: JSON.stringify({ message: "Hi" }),
      }),
    )
    expect(response.status).toBe(413)
  })

  it("is for signed-in users only", () => {
    expect(() =>
      createMelony({
        platform: "anthropic",
        agentId: "a",
        apiKey: "k",
        environmentId: "e",
        auth: visitors({ origins: ["https://shop.example.com"], secret: "s".repeat(40) }),
        attachments: true,
      }),
    ).toThrow(/signed-in users only/)
  })
})

describe("attachments kept in the customer's storage", () => {
  const stored: { name: string; text: string; user: string }[] = []
  const store: AttachmentOptions["store"] = (file, { user }) => {
    if (file.mediaType !== XLSX_TYPE) return undefined
    stored.push({ name: file.name, text: Buffer.from(file.bytes).toString(), user: user.id })
    return "1234"
  }

  it("hands the file to store and sends the agent a note, not the bytes", async () => {
    stored.length = 0
    const { fake, handler } = anthropic({ types: [XLSX_TYPE, "image/png"], store })
    const sessionId = await startChat(handler, { message: "Process this", attachments: [XLSX, PNG] })

    expect(stored).toEqual([{ name: "invoice-1234.xlsx", text: "PK fake sheet", user: "alice" }])
    const message = fake.sent.find((event) => event.type === "user.message")!
    expect(message.content).toEqual([
      { type: "text", text: `<attachment name="invoice-1234.xlsx" type="${XLSX_TYPE}" ref="1234"/>` },
      { type: "image", source: { type: "base64", media_type: "image/png", data: PNG.data } },
      { type: "text", text: "Process this" },
    ])

    const read = await (await call(handler, "GET", `/sessions/${sessionId}`)).json()
    expect(read.messages[0]).toMatchObject({
      role: "user",
      content: "Process this",
      attachments: [
        { name: "invoice-1234.xlsx", mediaType: XLSX_TYPE },
        { name: "Image", mediaType: "image/png" },
      ],
    })
    expect(JSON.stringify(read)).not.toContain("1234\"")
  })

  it("works the same on OpenAI", async () => {
    const { fake, handler } = openai({ types: [XLSX_TYPE], store })
    const sessionId = await startChat(handler, { message: "", attachments: [XLSX] })

    const sent = fake.sent.find((event) => event.type === "agent.session.input.message")!
    const content = (sent.input as { content: unknown }[])[0]!.content
    expect(content).toEqual([
      { type: "input_text", text: `<attachment name="invoice-1234.xlsx" type="${XLSX_TYPE}" ref="1234"/>` },
    ])
    const read = await (await call(handler, "GET", `/sessions/${sessionId}`)).json()
    expect(read.messages[0]).toMatchObject({ content: "", attachments: [{ name: "invoice-1234.xlsx", mediaType: XLSX_TYPE }] })
  })

  it("refuses a type the platform cannot read when store does not keep it", async () => {
    const { fake, handler } = anthropic({ types: [XLSX_TYPE], store: () => undefined })
    const response = await call(handler, "POST", "/sessions", { message: "Hi", attachments: [XLSX] })
    expect(response.status).toBe(415)
    expect(fake.sent).toHaveLength(0)
  })

  it("answers with a plain error when store fails, and sends nothing", async () => {
    const logged: unknown[] = []
    const fake = fakeAnthropic(() => {})
    const options = { agentId: "agent_1", apiKey: "sk-test", environmentId: "env_1" }
    const handler = createMelony({
      platform: "anthropic",
      ...options,
      auth,
      attachments: {
        types: [XLSX_TYPE],
        store: () => {
          throw new Error("bucket gs://secret-bucket denied")
        },
      },
      adapter: createAnthropicAdapter({ ...options, client: fake.client, log: () => {} }),
      log: (...args) => logged.push(args),
    }).handler()

    const response = await call(handler, "POST", "/sessions", { message: "Hi", attachments: [XLSX] })
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: "invoice-1234.xlsx could not be saved. Try again." })
    expect(logged).toHaveLength(1)
    expect(fake.sent).toHaveLength(0)
  })

  it("still refuses types the customer did not list", async () => {
    const { handler } = anthropic({ types: [XLSX_TYPE], store })
    expect((await call(handler, "POST", "/sessions", { message: "Hi", attachments: [PDF] })).status).toBe(415)
  })
})

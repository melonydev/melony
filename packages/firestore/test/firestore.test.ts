import { Firestore } from "@google-cloud/firestore"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { firestoreSessionStore, firestoreUsageStore, type FirestoreLike } from "../src/index.js"
import { fakeFirestore } from "./fake-firestore.js"

// The same suite runs against an in-memory stand-in, and against the real
// Firestore emulator when FIRESTORE_EMULATOR_HOST is set
// (`pnpm --filter @melony/firestore test:emulator`, needs Java 21).
const emulator = process.env.FIRESTORE_EMULATOR_HOST

describe("Firestore stores (in-memory stand-in)", () => {
  const fake = fakeFirestore()
  suite(() => fake)
})

describe.skipIf(!emulator)("Firestore stores (emulator)", () => {
  let client: Firestore
  beforeAll(() => {
    client = new Firestore({ projectId: "demo-melony" })
  })
  afterAll(async () => {
    await client?.terminate()
  })
  // The structural type must accept the official client as-is.
  suite(() => client satisfies FirestoreLike)
})

function suite(database: () => FirestoreLike) {
  const prefix = `t${Date.now()}`
  const db: FirestoreLike = new Proxy({} as FirestoreLike, {
    get: (_target, property) => {
      const value = Reflect.get(database(), property)
      return typeof value === "function" ? value.bind(database()) : value
    },
  })

  it("creates, reads, lists newest first per user, and updates sessions", async () => {
    const store = firestoreSessionStore(db, { collection: `${prefix}_sessions` })
    const base = { title: "Hi", preview: "Hi", createdAt: "2026-01-01T00:00:00.000Z" }
    await store.create({ ...base, id: "s1", userId: "alice", updatedAt: "2026-01-01T00:00:00.000Z" })
    await store.create({ ...base, id: "s2", userId: "alice", updatedAt: "2026-01-02T00:00:00.000Z" })
    await store.create({ ...base, id: "s3", userId: "bob", updatedAt: "2026-01-03T00:00:00.000Z" })

    expect(await store.get("s1")).toEqual({ ...base, id: "s1", userId: "alice", updatedAt: "2026-01-01T00:00:00.000Z" })
    expect(await store.get("missing")).toBeNull()
    expect(await store.get("a/b")).toBeNull()
    expect((await store.listByUser("alice")).map((record) => record.id)).toEqual(["s2", "s1"])
    expect((await store.listByUser("bob")).map((record) => record.id)).toEqual(["s3"])

    await store.update("s1", { preview: "Shipped", updatedAt: "2026-01-05T00:00:00.000Z" })
    expect(await store.get("s1")).toMatchObject({ preview: "Shipped", title: "Hi" })
    expect((await store.listByUser("alice")).map((record) => record.id)).toEqual(["s1", "s2"])
  })

  it("refuses to create the same session twice", async () => {
    const store = firestoreSessionStore(db, { collection: `${prefix}_dupes` })
    const record = { id: "s1", userId: "alice", title: "", preview: "", createdAt: "", updatedAt: "" }
    await store.create(record)
    await expect(store.create({ ...record, userId: "mallory" })).rejects.toThrow()
    expect(await store.get("s1")).toMatchObject({ userId: "alice" })
  })

  it("counts daily usage atomically and stops at each limit", async () => {
    const usage = firestoreUsageStore(db, { collection: `${prefix}_usage` })
    const counters = (visitor: string) => [
      { key: "a_agent", limit: 5, message: "busy" },
      { key: `v_${visitor}`, limit: 2, message: "visitor limit" },
    ]

    // Concurrent messages from one visitor: exactly two get through.
    const results = await Promise.all([1, 2, 3, 4].map(() => usage.consume("2026-01-01", counters("x"))))
    expect(results.filter((result) => result === null)).toHaveLength(2)
    expect(results.filter((result) => result?.message === "visitor limit")).toHaveLength(2)

    // The agent-wide cap (5) applies across visitors.
    expect(await usage.consume("2026-01-01", counters("y"))).toBeNull()
    expect(await usage.consume("2026-01-01", counters("y"))).toBeNull()
    expect(await usage.consume("2026-01-01", counters("z"))).toBeNull()
    expect(await usage.consume("2026-01-01", counters("z"))).toMatchObject({ message: "busy" })

    // A new day starts from zero.
    expect(await usage.consume("2026-01-02", counters("x"))).toBeNull()
  })
}

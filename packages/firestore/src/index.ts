import type { SessionPatch, SessionRecord, SessionStore, UsageStore } from "@melony/server"

// Firestore stores for Cloud Run and other multi-instance servers.
//
// They take the Firestore instance you already have, from `firebase-admin`
// (`getFirestore()`) or `@google-cloud/firestore` (`new Firestore()`). Melony
// imports neither, so `@melony/server` stays light for everyone else.

/** The slice of the Firestore client these stores use. Both official clients match it. */
export interface FirestoreLike {
  collection(path: string): FirestoreCollection
  runTransaction<T>(run: (transaction: FirestoreTransaction) => Promise<T>): Promise<T>
}

interface FirestoreDocRef {
  get(): Promise<FirestoreDocSnapshot>
  create(data: Record<string, unknown>): Promise<unknown>
  update(data: Record<string, unknown>): Promise<unknown>
}

interface FirestoreDocSnapshot {
  readonly exists: boolean
  data(): Record<string, unknown> | undefined
}

interface FirestoreQuery {
  limit(count: number): FirestoreQuery
  get(): Promise<{ docs: Array<{ id: string; data(): Record<string, unknown> }> }>
}

interface FirestoreCollection extends FirestoreQuery {
  doc(id: string): FirestoreDocRef
  where(field: string, op: "==", value: unknown): FirestoreQuery
}

interface FirestoreTransaction {
  get(ref: FirestoreDocRef): Promise<FirestoreDocSnapshot>
  set(ref: FirestoreDocRef, data: Record<string, unknown>): unknown
}

export type FirestoreStoreOptions = {
  /** Collection name. Use different ones for signed-in users and website visitors. */
  collection?: string
}

/** How many of a user's sessions `listByUser` reads. History shows the newest. */
const MAX_LISTED = 200

/**
 * Keeps the session index (which session belongs to which user, title and
 * preview) in Firestore. Messages stay on the agent platform.
 */
export function firestoreSessionStore(db: FirestoreLike, options: FirestoreStoreOptions = {}): SessionStore {
  const sessions = db.collection(options.collection ?? "melony_sessions")

  return {
    async create(record) {
      const { id, ...data } = record
      await sessions.doc(safeId(id)).create(data)
    },

    async get(sessionId) {
      if (!isSafeId(sessionId)) return null
      const snapshot = await sessions.doc(sessionId).get()
      return snapshot.exists ? toRecord(sessionId, snapshot.data() ?? {}) : null
    },

    async listByUser(userId) {
      // Equality only, so no composite index is needed; sorted here.
      const snapshot = await sessions.where("userId", "==", userId).limit(MAX_LISTED).get()
      return snapshot.docs
        .map((doc) => toRecord(doc.id, doc.data()))
        .filter((record): record is SessionRecord => record !== null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },

    async update(sessionId, patch: SessionPatch) {
      if (!isSafeId(sessionId)) return
      const data = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined))
      if (Object.keys(data).length) await sessions.doc(sessionId).update(data)
    },
  }
}

/**
 * Daily message counters for website visitors, kept in Firestore so every
 * Cloud Run instance shares them. Each document carries `expireAt`: add a
 * Firestore TTL policy on that field to delete old counters automatically.
 */
export function firestoreUsageStore(db: FirestoreLike, options: FirestoreStoreOptions = {}): UsageStore {
  const usage = db.collection(options.collection ?? "melony_usage")

  return {
    consume(day, counters) {
      return db.runTransaction(async (transaction) => {
        const refs = counters.map((counter) => usage.doc(safeId(`${day}_${counter.key}`)))
        const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)))
        const counts = snapshots.map((snapshot) => {
          const count = snapshot.exists ? snapshot.data()?.count : 0
          return typeof count === "number" ? count : 0
        })
        const blocked = counters.find((counter, index) => counts[index]! >= counter.limit)
        if (blocked) return blocked
        const expireAt = new Date(Date.parse(`${day}T00:00:00Z`) + 2 * 86_400_000)
        refs.forEach((ref, index) => transaction.set(ref, { count: counts[index]! + 1, day, expireAt }))
        return null
      })
    },
  }
}

function toRecord(id: string, data: Record<string, unknown>): SessionRecord | null {
  if (typeof data.userId !== "string") return null
  const text = (value: unknown) => (typeof value === "string" ? value : "")
  return {
    id,
    userId: data.userId,
    title: text(data.title),
    preview: text(data.preview),
    createdAt: text(data.createdAt),
    updatedAt: text(data.updatedAt),
  }
}

/** Firestore document IDs may not contain "/" or be "." or "..". */
function isSafeId(id: string) {
  return id.length > 0 && id.length <= 700 && !id.includes("/") && id !== "." && id !== ".."
}

function safeId(id: string) {
  if (!isSafeId(id)) throw new Error("Invalid document ID.")
  return id
}


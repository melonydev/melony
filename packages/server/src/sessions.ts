import type { SessionSummary } from "@melony/core"

/**
 * Neither platform knows your users, so Melony keeps one small index: which
 * session belongs to which user. It is not the conversation; messages stay on
 * the platform.
 */
export type SessionRecord = SessionSummary & { userId: string }

export type SessionPatch = Partial<Pick<SessionRecord, "title" | "preview" | "updatedAt">>

export interface SessionStore {
  create(record: SessionRecord): Promise<void>
  get(sessionId: string): Promise<SessionRecord | null>
  /** The user's sessions, most recently updated first. */
  listByUser(userId: string): Promise<SessionRecord[]>
  update(sessionId: string, patch: SessionPatch): Promise<void>
}

/** In-memory store for development and single-instance servers. Lost on restart. */
export class MemorySessionStore implements SessionStore {
  private readonly records = new Map<string, SessionRecord>()

  async create(record: SessionRecord) {
    this.records.set(record.id, { ...record })
  }

  async get(sessionId: string) {
    const record = this.records.get(sessionId)
    return record ? { ...record } : null
  }

  async listByUser(userId: string) {
    return [...this.records.values()]
      .filter((record) => record.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((record) => ({ ...record }))
  }

  async update(sessionId: string, patch: SessionPatch) {
    const record = this.records.get(sessionId)
    if (record) this.records.set(sessionId, { ...record, ...patch })
  }
}

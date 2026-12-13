import type { FirestoreLike } from "../src/index.js"

/**
 * A small in-memory stand-in for the Firestore client, enough for the stores.
 * Transactions run one at a time, which is how Firestore's retries look to callers.
 */
export function fakeFirestore(): FirestoreLike & { dump(): Map<string, Record<string, unknown>> } {
  const docs = new Map<string, Record<string, unknown>>()
  let queue = Promise.resolve()

  const docRef = (path: string) => ({
    path,
    async get() {
      const data = docs.get(path)
      return { exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined) }
    },
    async create(data: Record<string, unknown>) {
      if (docs.has(path)) throw new Error("ALREADY_EXISTS")
      docs.set(path, structuredClone(data))
    },
    async update(data: Record<string, unknown>) {
      const current = docs.get(path)
      if (!current) throw new Error("NOT_FOUND")
      docs.set(path, { ...current, ...structuredClone(data) })
    },
  })

  const query = (collection: string, filter?: [string, unknown], max = Infinity) => ({
    limit: (count: number) => query(collection, filter, count),
    async get() {
      const matches = [...docs.entries()]
        .filter(([path]) => path.startsWith(`${collection}/`) && !path.slice(collection.length + 1).includes("/"))
        .filter(([, data]) => !filter || data[filter[0]] === filter[1])
        .slice(0, max)
      return { docs: matches.map(([path, data]) => ({ id: path.split("/").at(-1)!, data: () => structuredClone(data) })) }
    },
  })

  return {
    collection: (path: string) => ({
      ...query(path),
      doc: (id: string) => docRef(`${path}/${id}`),
      where: (field: string, _op: "==", value: unknown) => query(path, [field, value]),
    }),
    runTransaction<T>(run: (transaction: any) => Promise<T>) {
      const result = queue.then(() =>
        run({
          get: (ref: ReturnType<typeof docRef>) => ref.get(),
          set: (ref: ReturnType<typeof docRef>, data: Record<string, unknown>) => {
            docs.set(ref.path, structuredClone(data))
          },
        }),
      )
      queue = result.then(
        () => undefined,
        () => undefined,
      )
      return result
    },
    dump: () => docs,
  } as FirestoreLike & { dump(): Map<string, Record<string, unknown>> }
}

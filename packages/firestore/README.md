# @melony/firestore

Firestore stores for [`@melony/server`](../server), for Cloud Run and any server that runs more than one instance.

```bash
npm install @melony/firestore firebase-admin
```

```ts
import { firestoreSessionStore, firestoreUsageStore } from "@melony/firestore"
import { initializeApp } from "firebase-admin/app"
import { getFirestore } from "firebase-admin/firestore"

const db = getFirestore(initializeApp())

createMelony({ ...options, sessions: firestoreSessionStore(db, { collection: "melony_sessions" }) })

// Anonymous website visitors also need the daily counters.
createMelony({
  ...options,
  auth: visitors({ origins, secret, usage: firestoreUsageStore(db, { collection: "melony_usage" }) }),
  sessions: firestoreSessionStore(db, { collection: "melony_sessions" }),
})
```

It takes the Firestore instance you already have, from `firebase-admin` or `@google-cloud/firestore`, and imports neither itself.

- **`firestoreSessionStore(db, { collection })`**: which session belongs to which user, with a title and preview. One document per session. Messages stay on the agent platform. Needs no composite index.
- **`firestoreUsageStore(db, { collection })`**: the visitor chat's daily counters, updated in a transaction so every instance shares them. Each document has an `expireAt` field: add a [TTL policy](https://firebase.google.com/docs/firestore/ttl) on it (the Cloud Run template's setup script does) and old counters delete themselves.

Signed-in users and website visitors are separate agents, so they are separate deployments; if they ever share a database, give each its own session collection.

## Tests

`pnpm test` runs the suite against an in-memory stand-in and checks that both official clients fit the types. `pnpm test:emulator` runs the same suite against the Firestore emulator (needs Java 21).

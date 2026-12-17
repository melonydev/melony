import type { App } from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"

// ────────────────────────────────────────────────────────────────────────────
//  YOUR AUTH GOES HERE
//
//  With MELONY_AUTH=users, `signedInUser` decides who is talking. Tools get the
//  user it returns, so they act only as that person. Return null to refuse
//  (401).
//
//  The widget (or your own app) sends `Authorization: Bearer <token>`, from
//  window.MelonyChat.getToken or data-token-url. The default verifies a
//  Firebase Auth ID token (`() => auth.currentUser.getIdToken()` on the page).
//  Using other auth? Replace the body: verify the JWT your own server signed,
//  then return { id: "<stable user id>", ...anything your tools need }.
//
//  With MELONY_AUTH=visitors nobody comes through here: visitors are
//  anonymous and handled by visitors() in index.ts.
// ────────────────────────────────────────────────────────────────────────────

export type AppUser = { id: string; email?: string }

export function signedInUser(firebase: App, devUser: string | undefined) {
  const auth = getAuth(firebase)

  return async (request: Request): Promise<AppUser | null> => {
    // Local development only (never on Cloud Run): DEV_USER=alice signs everyone in as alice.
    if (devUser) return { id: devUser }

    const header = request.headers.get("authorization") ?? ""
    const idToken = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
    if (!idToken) return null
    try {
      const decoded = await auth.verifyIdToken(idToken, true)
      return { id: decoded.uid, email: decoded.email }
    } catch {
      return null
    }
  }
}

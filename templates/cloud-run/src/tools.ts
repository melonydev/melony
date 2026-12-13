import { defineTool, type Visitor } from "@melony/server"
import { z } from "zod"
import type { AppUser } from "./auth.ts"

// Custom tools run here, in your server, with your access. Add each one to the
// agent on the platform too (`npm run tools` prints the JSON).
//
// Two lists, two agents:
//  - appTools: for signed-in users. `user` is who your auth says it is.
//  - websiteTools: for anonymous website visitors. Anything here, any stranger
//    can ask for. Keep it to public information.

export const appTools = [
  defineTool({
    name: "get_my_account",
    description: "Look up the signed-in customer's own account: plan and renewal date.",
    input: z.object({}),
    run: async (_input, { user }: { user: AppUser }) => {
      // Replace with a real lookup, scoped to user.id.
      return { userId: user.id, plan: "Pro", renewsOn: "2027-01-01" }
    },
  }),
]

export const websiteTools = [
  defineTool({
    name: "get_opening_hours",
    description: "Public opening hours and contact details.",
    input: z.object({}),
    run: async (_input, _context: { user: Visitor }) => {
      return { hours: "Mon–Fri 9:00–17:00", email: "hello@example.com" }
    },
  }),
]

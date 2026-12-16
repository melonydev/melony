import { defineTool, type Visitor } from "@melony/server"
import { z } from "zod"
import type { AppUser } from "./auth.ts"

// Custom tools run here, in your server, with your access. Add each one to the
// agent on the platform too (`npm run tools` prints the JSON).
//
// Who `user` is depends on MELONY_MODE:
//  - app:     the signed-in user your auth returned. Scope every read and write to user.id.
//  - website: an anonymous visitor. Anything a tool here can do, any stranger can
//             ask for, so keep website tools to public information.
type Caller = AppUser | Visitor

export const tools = [
  defineTool({
    name: "get_opening_hours",
    description: "Public opening hours and contact details.",
    input: z.object({}),
    run: async (_input, _context: { user: Caller }) => {
      // Replace with your own tool.
      return { hours: "Mon–Fri 9:00–17:00", email: "hello@example.com" }
    },
  }),
]

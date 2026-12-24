---
"@melony/server": minor
---

Different instructions and tools per user: `instructions: (user) => string` on `createMelony` gives a user's new chats their own instructions, and `tools` may now be a function of the user. Both replace the agent's own for that chat only; the agent on the platform never changes. Which tools may run is checked again on every message. Works on both platforms. Nothing changes when they are not set.

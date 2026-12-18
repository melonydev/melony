---
"@melony/core": minor
"@melony/server": minor
"@melony/react": minor
---

File attachments for signed-in users. Turn on `attachments` in `createMelony` and pass `attachments={{ accept: ATTACHMENT_TYPES[platform] }}` to `<MelonyChat>`: a paperclip in the composer (plus paste and drop) sends images, text files and, on Anthropic, PDFs with the message. The server checks type, size and count, and never stores files; they go to the platform inside the message. History shows each message's files by name. Not available for website visitors.

Breaking for custom adapters: `PlatformAdapter.runTurn` now takes `{ text, attachments }` instead of a string.

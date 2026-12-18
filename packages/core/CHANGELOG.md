# @melony/core

## 0.9.0

### Minor Changes

- d37cd99: Let a custom tool declare a `label` ("Checking your orders") that the chat shows beside the thinking dots while it runs. Tool names, inputs and results stay hidden by default.
  
  Reduced-motion users now get still dots and no rise or spinner animation, as intended; the rule had been broken by a stray copy of the retry button styles.

## 0.8.0

No changes in this release.

## 0.7.0

### Minor Changes

- 0fe23cd: File attachments for signed-in users. Turn on `attachments` in `createMelony` and pass `attachments={{ accept: ATTACHMENT_TYPES[platform] }}` to `<MelonyChat>`: a paperclip in the composer (plus paste and drop) sends images, text files and, on Anthropic, PDFs with the message. The server checks type, size and count, and never stores files; they go to the platform inside the message. History shows each message's files by name. Not available for website visitors.
  
  Breaking for custom adapters: `PlatformAdapter.runTurn` now takes `{ text, attachments }` instead of a string.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

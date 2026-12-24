# @melony/react

## 0.18.0

### Patch Changes

- @melony/core@0.18.0

## 0.17.0

### Minor Changes

- 47c0a1d: Show the chat in another language: `lang` and `translations` on `MelonyChat`, or on `window.MelonyChat` for the widget.

### Patch Changes

- @melony/core@0.17.0

## 0.16.0

### Minor Changes

- 1bfba66: Starters: `starters` on `createMelony` puts example questions in an empty chat as buttons, in the website widget and `MelonyChat`. Pass a list, or a function of the user and the page's language. Picking one sends it. With your own layout, use `chat.loadStarters()` and `ChatStarters`. Nothing changes when it is not set.

### Patch Changes

- Updated dependencies [1bfba66]
  - @melony/core@0.16.0

## 0.15.0

### Minor Changes

- b796e97: Show the agent's image, such as the customer's logo, beside the chat title and in the greeting: `avatarUrl` on `MelonyChat`, `data-avatar` on the widget script tag. Nothing changes when it is not set, and an image that fails to load is left out.

### Patch Changes

- @melony/core@0.15.0

## 0.14.0

### Minor Changes

- 25c9c11: The website chat panel has an expand button in its header. On larger screens it makes the panel up to 800px wide and almost full height, and back. On phones the panel stays full screen. `MelonyChat` takes `headerActions` for extra buttons at the end of its header.

### Patch Changes

- @melony/core@0.14.0

## 0.13.0

### Minor Changes

- 9836215: Widget tools: `defineTool({ widget: "order", ... })` sends the tool's successful result to the browser, and `widgets={{ order: OrderCard }}` on `MelonyChat` or `ChatMessages` draws it in the reply with your own component. Components get `{ data, send, latest }`, which is enough for suggested-reply buttons. A reopened chat draws widgets again from the results the platform kept.

### Patch Changes

- Updated dependencies [9836215]
  - @melony/core@0.13.0

## 0.12.0

### Minor Changes

- cc70429: Attachments can go to your own storage. `attachments.store(file, { user })` runs in your server for each file: return a reference (e.g. an invoice ID) and the agent gets the file's name, type and that reference instead of its bytes, or return undefined to send the file to the model as before. With `store`, any file type can be accepted. The chat shows the file as usual, in history too. The composer also recognizes `.xlsx` files the browser gives no type.

### Patch Changes

- @melony/core@0.12.0

## 0.11.0

### Minor Changes

- Export `ChatScroll` and `ChatHistory`, so an app can build the chat from parts: its own header, history where it wants it, its own empty state. `MelonyChat` is now made of the same parts. The README has a "Building blocks" section.

### Patch Changes

- @melony/core@0.11.0

## 0.10.0

### Minor Changes

- f8b8b50: The thinking dots now say what the agent is doing: a running tool's `label`, else "Thinking" while the platform reports the model is reasoning, else "Working". A new `thinking` event carries only that state, never the reasoning, and reaches every browser, visitors included. Both adapters send it: Anthropic from `agent.thinking` previews, OpenAI from reasoning items. `MelonyChat` takes `statusText` to replace the two words, and `useChat` returns `thinking`.

### Patch Changes

- Updated dependencies [f8b8b50]
  - @melony/core@0.10.0

## 0.9.0

### Minor Changes

- d37cd99: Let a custom tool declare a `label` ("Checking your orders") that the chat shows beside the thinking dots while it runs. Tool names, inputs and results stay hidden by default.
  
  Reduced-motion users now get still dots and no rise or spinner animation, as intended; the rule had been broken by a stray copy of the retry button styles.

### Patch Changes

- Updated dependencies [d37cd99]
  - @melony/core@0.9.0

## 0.8.0

### Minor Changes

- d5d29d3: Keep the thinking dots visible the whole time the agent is working, including while it runs tools, so the chat no longer looks stopped mid-reply. Bare links in replies now show their file name or host instead of the whole address.

### Patch Changes

- @melony/core@0.8.0

## 0.7.0

### Minor Changes

- 0fe23cd: File attachments for signed-in users. Turn on `attachments` in `createMelony` and pass `attachments={{ accept: ATTACHMENT_TYPES[platform] }}` to `<MelonyChat>`: a paperclip in the composer (plus paste and drop) sends images, text files and, on Anthropic, PDFs with the message. The server checks type, size and count, and never stores files; they go to the platform inside the message. History shows each message's files by name. Not available for website visitors.
  
  Breaking for custom adapters: `PlatformAdapter.runTurn` now takes `{ text, attachments }` instead of a string.

### Patch Changes

- Updated dependencies [0fe23cd]
  - @melony/core@0.7.0

## 0.6.0

### Patch Changes

- @melony/core@0.6.0

## 0.5.0

### Patch Changes

- @melony/core@0.5.0

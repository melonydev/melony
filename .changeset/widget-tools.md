---
"@melony/core": minor
"@melony/server": minor
"@melony/react": minor
---

Widget tools: `defineTool({ widget: "order", ... })` sends the tool's successful result to the browser, and `widgets={{ order: OrderCard }}` on `MelonyChat` or `ChatMessages` draws it in the reply with your own component. Components get `{ data, send, latest }`, which is enough for suggested-reply buttons. A reopened chat draws widgets again from the results the platform kept.

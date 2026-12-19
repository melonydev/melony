---
"@melony/core": minor
"@melony/server": minor
"@melony/react": minor
---

The thinking dots now say what the agent is doing: a running tool's `label`, else "Thinking" while the platform reports the model is reasoning, else "Working". A new `thinking` event carries only that state, never the reasoning, and reaches every browser, visitors included. Both adapters send it: Anthropic from `agent.thinking` previews, OpenAI from reasoning items. `MelonyChat` takes `statusText` to replace the two words, and `useChat` returns `thinking`.

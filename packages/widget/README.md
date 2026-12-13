# @melony/widget

The website chat: a chat button and panel for your website, served by **your own** server. It talks to [`createVisitorChat`](../server#createvisitorchatoptions-website-visitors) on that server and nowhere else: no Melony domain, no third-party script.

```html
<script src="https://chat.example.com/embed/v1.js" data-title="Ask us" async></script>
```

| Attribute | Default | |
| --- | --- | --- |
| `data-endpoint` | `<script origin>/api/site` | Where `createVisitorChat` is mounted |
| `data-title` | `Chat` | Header title |
| `data-subtitle` | | Line under the title |
| `data-theme` | `light` | `light`, `dark` or `system` |
| `data-position` | `right` | `right` or `left` |
| `data-color` | `#0f0f11` | Launcher colour |

`window.MelonyChat.open()`, `.close()` and `.toggle()` control it from your page.

## Serving the files

The package ships two static files under `widgetDir`:

- `embed/v1.js`: the loader (7 KB). It draws the button in a shadow root, so your page's styles and the chat never touch.
- `embed/v1/app.js`: the chat panel (React and `@melony/react`, about 126 KB gzipped), loaded on first open.

Serve them at your server's root:

```ts
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { widgetDir } from "@melony/widget"

app.get("/embed/*", async (c) => {
  if (c.req.path !== "/embed/v1.js" && c.req.path !== "/embed/v1/app.js") return c.notFound()
  return c.body(await readFile(join(widgetDir, c.req.path)), 200, { "content-type": "text/javascript" })
})
```

Or copy `node_modules/@melony/widget/dist/embed` to static hosting (for example Firebase Hosting) and set `data-endpoint` to your server. The `v1` in the path changes only for breaking changes to the script tag.

The visitor's anonymous token and last chat ID are kept in the website's `localStorage`. Nothing else is stored in the browser.

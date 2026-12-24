# @melony/widget

A chat button and panel for your website or app, served by **your own** server. It talks to [`createMelony`](../server) on that server (and, for signed-in users, to your own token URL) and nowhere else: no Melony domain, no third-party script.

```html
<script src="https://chat.example.com/embed/v1.js" data-title="Ask us" async></script>
```

## Who is chatting

The same widget works for both; the server's `auth` decides who may chat.

- **Anonymous visitors** (default, with `auth: visitors(...)`): the widget gets an anonymous token from the server by itself.
- **Signed-in users**: give the widget a token from your login. It is sent as `Authorization: Bearer <token>`, and fetched again once when the server answers 401.

```html
<!-- A login with a token in the browser, such as Firebase Auth. Set it before or after the script. -->
<script>window.MelonyChat = { getToken: () => auth.currentUser.getIdToken() }</script>
<script src="https://chat.example.com/embed/v1.js" async></script>

<!-- A login with cookies: a route on your own site that answers POST with { "token": "..." } -->
<script src="https://chat.example.com/embed/v1.js" data-token-url="/api/assistant-token" async></script>
```

With `data-token-url`, the request goes to your own site with its cookies, so your route can check its session as usual. Return a short-lived token (a few minutes) that your server's `auth` verifies, with the user's ID and whatever your tools need. Answer 401 when nobody is signed in.

| Attribute | Default | |
| --- | --- | --- |
| `data-endpoint` | `<script origin>/api/assistant` | Where `createMelony` is mounted |
| `data-token-url` | | Signed-in users: your route that answers POST with `{ token }` |
| `data-title` | `Chat` | Header title |
| `data-subtitle` | | Line under the title |
| `data-avatar` | | Image URL for the agent, such as your logo: beside the title and in the greeting |
| `data-theme` | `light` | `light`, `dark` or `system` |
| `data-position` | `right` | `right` or `left` |
| `data-color` | `#0f0f11` | Launcher colour |

Example questions for an empty chat come from the server, not the script tag: see [`starters`](../server#starters). They can depend on who is signed in and on the page's `<html lang>`, and changing them needs no change on the website.

**Another language.** Set the chat's language and text before the script. `translations` gives the chat's own text by its English text, including error messages from the server; text that isn't listed stays in English. Keep `{title}` and other `{names}` as they are. The agent still answers in whatever language its instructions say.

```html
<script>
  window.MelonyChat = { lang: "fr", translations: { "New chat": "Nouveau chat", "Hi, I’m {title}": "Bonjour, je suis {title}" } }
</script>
```

On larger screens, a button in the header makes the panel larger (up to 800px wide and almost full height) and back. On phones the panel is always full screen.

`window.MelonyChat.open()`, `.close()` and `.toggle()` control it from your page. `window.MelonyChat.getToken` may be set at any time before the chat is first opened.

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

A visitor's anonymous token and last chat ID are kept in the website's `localStorage`. A signed-in user's token stays in memory, and their last chat ID in `sessionStorage` (this tab only). Nothing else is stored in the browser.

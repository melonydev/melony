/*!
 * Melony website chat loader (v1). MIT licence.
 *
 *   <script src="https://chat.example.com/embed/v1.js" async></script>
 *
 * Served by your own server. It talks only to the server it was loaded from
 * (or data-endpoint) and, for signed-in users, to your own token URL. Never to
 * a Melony domain.
 *
 * Who is chatting:
 *   - Anonymous visitors (default): the server hands out a visitor token.
 *   - Signed-in users: give the widget a way to get a token from your login,
 *     either data-token-url, or a function set before or after this script:
 *       window.MelonyChat = { getToken: () => auth.currentUser.getIdToken() }
 *
 * Optional attributes:
 *   data-endpoint  where createMelony is mounted (default: <script origin>/api/assistant)
 *   data-token-url signed-in users: a URL on your site that answers POST with
 *                  { token }, sent with your site's cookies
 *   data-title     shown in the chat header (default: Chat)
 *   data-subtitle  small line under the title
 *   data-avatar    an image URL for the agent, such as your logo, beside the
 *                  title and in the greeting
 *   data-theme     light | dark | system   (default: light)
 *   data-position  right | left            (default: right)
 *   data-color     launcher colour, any CSS colour (default: #0f0f11)
 *
 * Another language: set window.MelonyChat = { lang, translations } before this
 * script. translations gives the chat's own text by its English text; text that
 * isn't listed stays in English.
 *
 * Draws a chat button. On first open it loads the chat panel (embed/v1/app.js)
 * into a shadow root, so the page's styles and the chat never touch.
 * Also exposes window.MelonyChat.open() / .close() / .toggle().
 */
;(function () {
  "use strict"

  if (window.MelonyChat && window.MelonyChat.__loaded) return
  // Settings the page set before this script ran, such as getToken.
  var preset = window.MelonyChat || {}

  function t(text) {
    var all = preset.translations
    return all && Object.prototype.hasOwnProperty.call(all, text) ? all[text] : text
  }

  var script = document.currentScript || document.querySelector('script[src*="/embed/v1.js"]')
  if (!script) return

  var scriptUrl = new URL(script.src, window.location.href)
  var base = scriptUrl.origin
  var appUrl = new URL("v1/app.js", scriptUrl).href
  var endpoint = (script.getAttribute("data-endpoint") || base + "/api/assistant").replace(/\/+$/, "")
  var tokenUrl = script.getAttribute("data-token-url") || ""
  var title = script.getAttribute("data-title") || t("Chat")
  var subtitle = script.getAttribute("data-subtitle") || ""
  var avatar = script.getAttribute("data-avatar") || ""
  var theme = script.getAttribute("data-theme") || "light"
  var side = script.getAttribute("data-position") === "left" ? "left" : "right"
  var color = script.getAttribute("data-color") || "#0f0f11"
  var dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches)

  var host = document.createElement("div")
  host.setAttribute("data-melony-chat", "")
  if (preset.lang) host.lang = preset.lang
  var root = host.attachShadow({ mode: "open" })

  // Motion is kept quiet: short ease-out fades and a 1–2px lift, nothing more.
  var ease = "cubic-bezier(.2,.8,.2,1)"
  var style = document.createElement("style")
  style.textContent =
    ":host{all:initial}" +
    ".launcher{position:fixed;bottom:20px;" + side + ":20px;z-index:2147483000;" +
    "width:56px;height:56px;margin:0;padding:0;border:0;border-radius:50%;cursor:pointer;" +
    "display:grid;place-items:center;color:#fff;-webkit-tap-highlight-color:transparent;" +
    "background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,0) 55%)," + color + ";" +
    "box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 0 0 1px rgba(9,14,21,.06)," +
    "0 2px 4px rgba(9,14,21,.1),0 8px 20px -6px rgba(9,14,21,.3);" +
    "transition:transform .2s " + ease + "}" +
    ".launcher:hover{transform:translateY(-2px)}" +
    ".launcher:active{transform:scale(.97)}" +
    ".launcher:focus{outline:0}" +
    ".launcher:focus-visible{box-shadow:0 0 0 3px " + (dark ? "#18181b" : "#fff") + ",0 0 0 5px " + color + "}" +
    ".launcher svg{position:absolute;width:26px;height:26px;transition:opacity .15s ease,transform .2s " + ease + "}" +
    ".launcher .close{opacity:0;transform:scale(.8)}" +
    ".open .launcher .chat{opacity:0;transform:scale(.8)}" +
    ".open .launcher .close{opacity:1;transform:none}" +
    ".panel{position:fixed;bottom:88px;" + side + ":20px;z-index:2147483001;" +
    "width:400px;height:min(640px,calc(100vh - 120px));display:flex;flex-direction:column;" +
    "border-radius:20px;overflow:hidden;background:" + (dark ? "#18181b" : "#fcfcfc") + ";" +
    "box-shadow:0 0 0 1px rgba(9,14,21,.06),0 24px 64px -12px rgba(9,14,21,.28),0 4px 16px rgba(9,14,21,.06);" +
    "opacity:0;transform:translateY(8px);visibility:hidden;pointer-events:none;" +
    "transition:opacity .15s ease,transform .15s ease,visibility 0s linear .15s}" +
    ".open .panel{opacity:1;transform:none;visibility:visible;pointer-events:auto;" +
    "transition:opacity .2s " + ease + ",transform .2s " + ease + ",visibility 0s}" +
    ".panel>*{flex:1;min-height:0}" +
    ".notice{margin:auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:" + (dark ? "#d4d4d8" : "#5d564b") + ";text-align:center}" +
    "@media (max-width:480px){.panel{inset:0;width:auto;height:auto;border-radius:0}}" +
    "@media (prefers-reduced-motion:reduce){.launcher,.launcher svg,.panel,.open .panel{transition:none}}"
  root.appendChild(style)

  var wrap = document.createElement("div")
  root.appendChild(wrap)

  var panel = document.createElement("div")
  panel.className = "panel"
  panel.setAttribute("role", "dialog")
  panel.setAttribute("aria-label", title)
  panel.id = "melony-panel"
  wrap.appendChild(panel)

  var launcher = document.createElement("button")
  launcher.type = "button"
  launcher.className = "launcher"
  launcher.setAttribute("aria-label", t("Open chat"))
  launcher.setAttribute("aria-expanded", "false")
  launcher.setAttribute("aria-controls", "melony-panel")
  launcher.innerHTML =
    '<svg class="chat" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M9 3.5h6a6.5 6.5 0 0 1 6.5 6.5v1.5a6.5 6.5 0 0 1-6.5 6.5h-4.2l-3.9 2.9a.9.9 0 0 1-1.4-.7v-2.6A6.5 6.5 0 0 1 2.5 11.5V10A6.5 6.5 0 0 1 9 3.5ZM7.3 10.75a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0Zm3.5 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0Zm3.5 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0Z"/></svg>' +
    '<svg class="close" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
  wrap.appendChild(launcher)

  var mounted = false
  var isOpen = false

  function showNotice(text) {
    panel.innerHTML = ""
    var notice = document.createElement("p")
    notice.className = "notice"
    notice.textContent = text
    panel.appendChild(notice)
  }

  function mountApp() {
    if (mounted) return
    mounted = true
    var config = {
      endpoint: endpoint,
      // Read when a token is needed, so getToken may be set after this script.
      getToken: api.getToken ? function () { return api.getToken() } : undefined,
      tokenUrl: tokenUrl ? new URL(tokenUrl, window.location.href).href : undefined,
      title: title,
      subtitle: subtitle,
      avatarUrl: avatar ? new URL(avatar, window.location.href).href : undefined,
      dark: dark,
      lang: preset.lang,
      translations: preset.translations,
      root: root,
      panel: panel,
    }
    if (window.MelonyWidgetApp) return window.MelonyWidgetApp.mount(config)
    var tag = document.createElement("script")
    tag.src = appUrl
    tag.async = true
    tag.onload = function () {
      if (window.MelonyWidgetApp) window.MelonyWidgetApp.mount(config)
      else showNotice(t("The chat could not load."))
    }
    tag.onerror = function () {
      mounted = false
      showNotice(t("The chat could not load. Check your connection and try again."))
    }
    document.head.appendChild(tag)
  }

  function open() {
    mountApp()
    isOpen = true
    wrap.className = "open"
    launcher.setAttribute("aria-expanded", "true")
    launcher.setAttribute("aria-label", t("Close chat"))
    window.setTimeout(function () {
      var input = root.querySelector("textarea")
      if (isOpen && input) input.focus()
    }, 200)
  }

  function close() {
    isOpen = false
    wrap.className = ""
    launcher.setAttribute("aria-expanded", "false")
    launcher.setAttribute("aria-label", t("Open chat"))
  }

  function toggle() {
    if (isOpen) close()
    else open()
  }

  launcher.addEventListener("click", toggle)
  document.addEventListener("keydown", function (event) {
    if (isOpen && event.key === "Escape") {
      close()
      launcher.focus()
    }
  })

  function mount() {
    document.body.appendChild(host)
  }
  if (document.body) mount()
  else document.addEventListener("DOMContentLoaded", mount)

  var api = { open: open, close: close, toggle: toggle, getToken: preset.getToken, __loaded: true }
  window.MelonyChat = api
})()

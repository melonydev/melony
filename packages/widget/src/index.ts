import { fileURLToPath } from "node:url"

/**
 * The folder holding the widget's files, to serve as static files:
 *
 *   embed/v1.js       the loader your website's <script> tag points at
 *   embed/v1/app.js   the chat panel, loaded on first open
 *
 * Serve this folder at your server's root, so the loader is at
 * https://chat.example.com/embed/v1.js. Or copy it to Firebase Hosting.
 */
export const widgetDir: string = fileURLToPath(new URL(".", import.meta.url))

/** Paths of the widget files under `widgetDir`, as served. */
export const widgetFiles = ["embed/v1.js", "embed/v1/app.js"] as const

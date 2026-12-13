// The loader is hand-written ES5 so it runs on any page. It ships as-is.
import { copyFileSync, mkdirSync } from "node:fs"
mkdirSync("dist/embed", { recursive: true })
copyFileSync("src/loader.js", "dist/embed/v1.js")

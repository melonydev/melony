import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const apiPort = process.env.PORT ?? 8787
let warned = false

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://localhost:${apiPort}`,
        // When the API server is down, log one line (not a stack trace per
        // request) and answer with an error the chat can show.
        configure: (proxy) => {
          proxy.on("error", (_error, _request, response) => {
            if (!warned) {
              warned = true
              console.warn(
                `[example] API server is not running on :${apiPort}. Check the dev:server output (is examples/basic/.env filled in?).`,
              )
            }
            if ("writeHead" in response && !response.headersSent) {
              response.writeHead(502, { "content-type": "application/json" })
              response.end(JSON.stringify({ error: "The example API server is not running." }))
            }
          })
          proxy.on("proxyRes", () => {
            warned = false
          })
        },
      },
    },
  },
})

import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// The chat panel: React + @melony/react in one self-contained file, loaded by
// the loader on first open. No external URLs, no Melony domain.
export default defineConfig({
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "dist/embed/v1",
    emptyOutDir: true,
    sourcemap: false,
    lib: {
      entry: "src/app.tsx",
      formats: ["iife"],
      name: "MelonyWidgetApp",
      fileName: () => "app.js",
    },
  },
})

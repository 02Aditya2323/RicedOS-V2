import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// v86 is single-threaded (no SharedArrayBuffer), so the page does not need
// cross-origin isolation. COOP alone keeps other origins from scripting it.
const headers = { "Cross-Origin-Opener-Policy": "same-origin" };

export default defineConfig({
  plugins: [react()],
  server: { headers, allowedHosts: true },
  preview: { headers, allowedHosts: true },
  optimizeDeps: { exclude: ["v86"] },
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1500 },
});

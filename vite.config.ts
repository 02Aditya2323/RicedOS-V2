import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import type { Server } from "node:http";
import { attachRelay } from "./server/relay.mjs";

// v86 is single-threaded (no SharedArrayBuffer), so the page does not need
// cross-origin isolation. COOP alone keeps other origins from scripting it.
const headers = { "Cross-Origin-Opener-Policy": "same-origin" };

/** Serves the guest's network relay (Wisp over WebSocket) at /wisp/ on the same origin. */
function networkRelay(): Plugin {
  const install = (server: { httpServer: unknown; middlewares: { use: (fn: never) => void } }) => {
    if (!server.httpServer) return;
    const relay = attachRelay(server.httpServer as Server, { log: (line) => console.log(`[relay] ${line}`) });
    server.middlewares.use(relay.middleware as never);
  };
  return { name: "ricedos-network-relay", configureServer: install, configurePreviewServer: install };
}

export default defineConfig({
  plugins: [react(), networkRelay()],
  server: { headers, allowedHosts: true },
  preview: { headers, allowedHosts: true },
  optimizeDeps: { exclude: ["v86"] },
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1500 },
});

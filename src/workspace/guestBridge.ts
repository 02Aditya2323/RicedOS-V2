// Answers the service worker's /__guest/<port>/… requests by forwarding them to the web
// server inside Linux (agent TCP channel, see src/runtime/http.ts and public/sw.js).
import { LinuxRuntime } from "../LinuxRuntime";
import type { GuestRequest } from "../runtime/protocol";

let started = false;

export function startGuestBridge() {
  if (started || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  started = true;
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { type?: string; port?: number; request?: GuestRequest } | null;
    const reply = event.ports[0];
    if (data?.type !== "ricedos-guest-http" || !reply || !data.request || !data.port) return;
    LinuxRuntime.getInstance().guestHttp(data.port, data.request).then(
      (response) => reply.postMessage({ ok: true, response }, [response.body.buffer]),
      (error) => reply.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    );
  });
  navigator.serviceWorker.startMessages();
}

/** URL of a page served by Linux, as the preview iframe loads it. */
export const previewUrl = (port: number, path = "/") => `/__guest/${port}${path.startsWith("/") ? path : `/${path}`}`;

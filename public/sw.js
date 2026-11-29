/* RicedOS offline cache. Debian rootfs bodies are named by content hash, so a
   cached copy can never be stale: serve them cache-first. Everything else
   (fs.json, boot manifest, kernel, app bundle) uses the network/HTTP cache and
   is verified by the app itself. */
const CACHE = "ricedos-rootfs-v1";

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) =>
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("ricedos-") && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })()),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("Range")) return;
  const url = new URL(request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith("/debian-9p/base/")) return;
  event.respondWith((async () => {
    let cache;
    try {
      cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
    } catch { /* Storage may be unavailable; fall through to the network. */ }
    const response = await fetch(request);
    if (cache && response.ok && response.status === 200) event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
    return response;
  })());
});

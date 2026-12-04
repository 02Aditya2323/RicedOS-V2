/* RicedOS service worker.

   1. Offline cache. Debian rootfs bodies are named by content hash, so a cached copy can
      never be stale: serve them cache-first. Everything else (fs.json, boot manifest,
      kernel, app bundle) uses the network/HTTP cache and is verified by the app itself.

   2. Previews of web servers running inside Linux. /__guest/<port>/<path> is answered by
      the desktop page, which forwards the request to 127.0.0.1:<port> in the guest over
      the agent (see src/workspace/guestBridge.ts). Absolute links inside a preview
      ("/static/app.js") are routed back to the same guest port. */
const CACHE = "ricedos-rootfs-v1";
const GUEST = /^\/__guest\/(\d{1,5})(\/.*)?$/;
/** Preview documents (client id -> port), so their subresources route without a referrer. */
const previewClients = new Map();
/** Cookies set by guest servers, per port. Kept here because synthetic responses cannot set them. */
const cookieJars = new Map();

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) =>
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("ricedos-") && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })()),
);

function guestTarget(event, url) {
  const direct = GUEST.exec(url.pathname);
  if (direct) return { port: Number(direct[1]), path: (direct[2] || "/") + url.search, direct: true };
  const fromClient = previewClients.get(event.clientId);
  if (fromClient) return { port: fromClient, path: url.pathname + url.search };
  try {
    const referrer = event.request.referrer ? new URL(event.request.referrer) : null;
    const match = referrer && referrer.origin === location.origin ? GUEST.exec(referrer.pathname) : null;
    if (match) return { port: Number(match[1]), path: url.pathname + url.search };
  } catch { /* no usable referrer */ }
  return null;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  const target = guestTarget(event, url);
  if (target) { event.respondWith(proxy(event, target)); return; }
  if (request.method !== "GET" || request.headers.has("Range") || !url.pathname.startsWith("/debian-9p/base/")) return;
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

const page = (status, title, detail) => new Response(
  `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font:14px system-ui;background:#0f1320;color:#c8d3f5;display:grid;place-items:center;height:100vh;margin:0}main{max-width:460px;text-align:center}h1{font-size:17px;color:#e6ecff}code{background:#1e2335;padding:2px 6px;border-radius:5px}</style><main><h1>${title}</h1><p>${detail}</p></main>`,
  { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
);

async function desktopClient() {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return all.find((client) => !GUEST.test(new URL(client.url).pathname));
}

function ask(client, message, transfer) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve({ ok: false, error: "The desktop did not answer in time." }), 70_000);
    channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
    client.postMessage(message, [channel.port2, ...transfer]);
  });
}

async function proxy(event, { port, path, direct }) {
  const request = event.request;
  const pathname = new URL(request.url).pathname;
  if (direct && !/^\/__guest\/\d+\//.test(pathname)) {
    // /__guest/8000 -> /__guest/8000/ so the page's relative links resolve.
    return Response.redirect(`/__guest/${port}/${new URL(request.url).search}`, 302);
  }
  // A page navigated to an absolute path ("/about"): move it under its preview prefix so
  // its own relative links and the address bar stay correct.
  if (!direct && request.mode === "navigate") return Response.redirect(`/__guest/${port}${path}`, 302);
  if (event.resultingClientId) previewClients.set(event.resultingClientId, port);
  const client = await desktopClient();
  if (!client) return page(503, "RicedOS is not open", "Previews are served by the RicedOS desktop. Open it in another tab, then reload this page.");
  const headers = [];
  request.headers.forEach((value, name) => { if (name !== "cookie") headers.push([name, value]); });
  const jar = cookieJars.get(port);
  if (jar && jar.size) headers.push(["Cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; ")]);
  const body = ["GET", "HEAD"].includes(request.method) ? undefined : new Uint8Array(await request.arrayBuffer());
  const reply = await ask(client, { type: "ricedos-guest-http", port, request: { method: request.method, path, headers, body } }, body ? [body.buffer] : []);
  if (!reply.ok) {
    const missing = /Nothing is listening/.test(reply.error);
    return page(missing ? 502 : 504, missing ? `Nothing is listening on port ${port}` : "The preview failed",
      missing ? `Start a server in a RicedOS terminal, for example <code>python3 -m http.server ${port}</code>, then reload.` : String(reply.error));
  }
  const response = reply.response;
  const out = new Headers();
  for (const [name, value] of response.headers) {
    const key = name.toLowerCase();
    if (key === "set-cookie") { remember(port, value); continue; }
    // Let the page render inside the desktop's preview window.
    if (key === "x-frame-options" || key === "content-security-policy" || key === "cross-origin-opener-policy" || key === "cross-origin-embedder-policy") continue;
    if (key === "location") { out.append(name, rewriteLocation(port, value)); continue; }
    try { out.append(name, value); } catch { /* invalid header value */ }
  }
  const status = response.status < 200 ? 502 : response.status;
  const empty = status === 204 || status === 304 || request.method === "HEAD";
  return new Response(empty ? null : response.body, { status, statusText: response.statusText, headers: out });
}

function rewriteLocation(port, value) {
  if (value.startsWith("/") && !value.startsWith("//")) return `/__guest/${port}${value}`;
  try {
    const url = new URL(value);
    if (["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(url.hostname)) {
      return `/__guest/${url.port || (url.protocol === "https:" ? 443 : 80)}${url.pathname}${url.search}${url.hash}`;
    }
  } catch { /* relative: the browser resolves it against the preview URL */ }
  return value;
}

function remember(port, header) {
  const [pair, ...attributes] = header.split(";");
  const eq = pair.indexOf("=");
  if (eq < 1) return;
  const name = pair.slice(0, eq).trim(), value = pair.slice(eq + 1).trim();
  const jar = cookieJars.get(port) ?? new Map();
  cookieJars.set(port, jar);
  const expired = attributes.some((a) => {
    const [k, v = ""] = a.split("=").map((x) => x.trim());
    return (/^max-age$/i.test(k) && Number(v) <= 0) || (/^expires$/i.test(k) && Date.parse(v) < Date.now());
  });
  if (expired) jar.delete(name);
  else jar.set(name, value);
}

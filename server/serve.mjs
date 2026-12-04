#!/usr/bin/env node
// Production server for a built RicedOS (`npm run build && npm run serve`).
// Serves dist/ and the guest's network relay (/wisp/) from one origin.
//
//   PORT=8080 HOST=127.0.0.1 npm run serve
//   RICEDOS_ALLOWED_HOSTS=ricedos.example.com   accept that Host header (behind a proxy)
//   RICEDOS_RELAY_PRIVATE=1                     let Linux reach LAN/localhost addresses
import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attachRelay } from "./relay.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("../dist/", import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "127.0.0.1";
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};

if (!existsSync(path.join(ROOT, "index.html"))) {
  console.error("dist/ is missing. Run `npm run build` first.");
  process.exit(1);
}

function send(req, res, file) {
  const stat = statSync(file);
  const relative = path.relative(ROOT, file).split(path.sep).join("/");
  // Hashed bundles and content-addressed Debian files never change.
  const immutable = relative.startsWith("assets/") || relative.startsWith("debian-9p/base/");
  res.writeHead(200, {
    "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(file).pipe(res);
}

let relay;
const server = http.createServer((req, res) => relay.middleware(req, res, () => {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); }
  catch { res.writeHead(400).end(); return; }
  const file = path.resolve(ROOT, `.${pathname}`);
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isFile()) return send(req, res, file);
  // Unknown asset paths are real 404s; everything else is the app.
  if (path.extname(pathname)) { res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found"); return; }
  send(req, res, path.join(ROOT, "index.html"));
}));
relay = attachRelay(server, { log: (line) => console.log(`[relay] ${line}`) });
server.listen(PORT, HOST, () => {
  console.log(`RicedOS on http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}  (network relay at /wisp/${relay.allowPrivate ? ", private addresses allowed" : ""})`);
});

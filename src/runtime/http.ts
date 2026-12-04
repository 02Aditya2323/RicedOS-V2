// A small HTTP/1.1 client for talking to web servers running inside Linux.
// The bytes travel over an agent TCP channel (agent.c dials 127.0.0.1:<port> in the
// guest); the service worker turns /__guest/<port>/… requests into calls to this.
// Erasable TypeScript, no imports: the Node test harness loads it directly.

export interface GuestRequest { method: string; path: string; headers: [string, string][]; body?: Uint8Array }
export interface GuestResponse { status: number; statusText: string; headers: [string, string][]; body: Uint8Array }

const LIMIT = 128 * 1024 * 1024;
/** Hop-by-hop and framing headers: set by us per request, never forwarded. */
const HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer", "host", "content-length", "accept-encoding"]);
const encoder = new TextEncoder();
const latin1 = new TextDecoder("latin1");

export function encodeRequest(port: number, request: GuestRequest): Uint8Array {
  const lines = [`${request.method} ${request.path || "/"} HTTP/1.1`, `Host: localhost:${port}`, "Connection: close", "Accept-Encoding: identity"];
  for (const [name, value] of request.headers) {
    if (HOP.has(name.toLowerCase()) || /[\r\n]/.test(name + value)) continue;
    lines.push(`${name}: ${value}`);
  }
  const body = request.body ?? new Uint8Array(0);
  if (body.length || !["GET", "HEAD"].includes(request.method)) lines.push(`Content-Length: ${body.length}`);
  const head = encoder.encode(`${lines.join("\r\n")}\r\n\r\n`);
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  return out;
}

function indexOf(haystack: Uint8Array, needle: number[], from = 0) {
  outer: for (let i = from; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
const CRLF = [13, 10];
const CRLFCRLF = [13, 10, 13, 10];

/** Accumulates a response; `complete` turns true once the body is fully framed. */
export class ResponseParser {
  private chunks: Uint8Array[] = [];
  private size = 0;
  private head: { status: number; statusText: string; headers: [string, string][]; bodyStart: number; length: number | null; chunked: boolean } | null = null;
  private method: string;
  complete = false;
  get started() { return this.size > 0; }

  constructor(method = "GET") { this.method = method; }

  push(bytes: Uint8Array) {
    this.size += bytes.length;
    if (this.size > LIMIT) throw new Error("The response is larger than 128 MiB.");
    this.chunks.push(bytes);
    const all = this.bytes();
    if (!this.head) {
      const end = indexOf(all, CRLFCRLF);
      if (end < 0) return;
      const lines = latin1.decode(all.subarray(0, end)).split("\r\n");
      const match = /^HTTP\/1\.[01] (\d{3}) ?(.*)$/.exec(lines[0]);
      if (!match) throw new Error("Linux answered with something that is not HTTP.");
      const headers: [string, string][] = [];
      for (const line of lines.slice(1)) {
        const colon = line.indexOf(":");
        if (colon > 0) headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
      }
      const get = (name: string) => headers.find(([key]) => key.toLowerCase() === name)?.[1];
      const status = Number(match[1]);
      const bodyless = this.method === "HEAD" || status === 204 || status === 304 || (status >= 100 && status < 200);
      this.head = {
        status, statusText: match[2], headers, bodyStart: end + 4,
        length: bodyless ? 0 : get("content-length") !== undefined ? Number(get("content-length")) : null,
        chunked: !bodyless && /chunked/i.test(get("transfer-encoding") ?? ""),
      };
    }
    const h = this.head;
    if (h.chunked) this.complete = this.dechunk(all.subarray(h.bodyStart)) !== null;
    else if (h.length !== null) this.complete = all.length - h.bodyStart >= h.length;
  }

  private bytes() {
    if (this.chunks.length > 1) {
      const joined = new Uint8Array(this.size);
      let offset = 0;
      for (const chunk of this.chunks) { joined.set(chunk, offset); offset += chunk.length; }
      this.chunks = [joined];
    }
    return this.chunks[0] ?? new Uint8Array(0);
  }

  /** The decoded body, or null while the terminating chunk has not arrived. */
  private dechunk(data: Uint8Array): Uint8Array | null {
    const parts: Uint8Array[] = [];
    let offset = 0, total = 0;
    for (;;) {
      const lineEnd = indexOf(data, CRLF, offset);
      if (lineEnd < 0) return null;
      const size = parseInt(latin1.decode(data.subarray(offset, lineEnd)).split(";")[0].trim(), 16);
      if (!Number.isFinite(size)) throw new Error("Malformed chunked response from Linux.");
      offset = lineEnd + 2;
      if (size === 0) break;
      if (data.length < offset + size + 2) return null;
      parts.push(data.subarray(offset, offset + size));
      total += size;
      offset += size + 2;
    }
    const body = new Uint8Array(total);
    let at = 0;
    for (const part of parts) { body.set(part, at); at += part.length; }
    return body;
  }

  /** The response so far; call once `complete`, or when the connection closed. */
  result(): GuestResponse {
    const h = this.head;
    if (!h) throw new Error(this.size ? "Linux closed the connection mid-response." : "Linux closed the connection without answering.");
    const raw = this.bytes().subarray(h.bodyStart);
    const body = h.chunked ? this.dechunk(raw) ?? raw : h.length !== null ? raw.subarray(0, h.length) : raw;
    const headers = h.headers.filter(([name]) => !HOP.has(name.toLowerCase()));
    return { status: h.status, statusText: h.statusText, headers, body: body.slice() };
  }
}

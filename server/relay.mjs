// RicedOS network relay: a Wisp v1 server (https://github.com/MercuryWorkshop/wisp-protocol).
//
// The emulated PC has a virtio network card whose packets are terminated in the browser
// (src/runtime/net.ts). TCP streams and UDP datagrams leave through this relay as Wisp
// streams over one WebSocket. It runs inside the Vite dev and preview servers and in
// `npm run serve`, at the same origin as the desktop, so no third party sees the traffic.
//
// Safety defaults:
//  - Only pages served by this server may connect: the Host must be an allowed host and
//    the Origin must match it. This also defeats DNS rebinding. A request with no Origin
//    (not a browser) is accepted only from this machine, for the test harness.
//  - Private, loopback and link-local destinations are refused unless
//    RICEDOS_RELAY_PRIVATE=1, so the VM cannot reach services on your machine or LAN.
import dgram from "node:dgram";
import dns from "node:dns";
import net from "node:net";
import { WebSocketServer } from "ws";

export const RELAY_PATH = "/wisp/";
export const INFO_PATH = "/__ricedos/relay";

const TYPE = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4, INFO: 5 };
const STREAM = { TCP: 1, UDP: 2 };
const REASON = { VOLUNTARY: 0x02, NETWORK: 0x03, INVALID: 0x41, UNREACHABLE: 0x42, TIMEOUT: 0x43, REFUSED: 0x44, BLOCKED: 0x48 };
const BUFFER_PACKETS = 128;
const MAX_STREAMS = 512;
const HIGH_WATER = 8 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;

const truthy = (value) => /^(1|true|yes|on)$/i.test(String(value ?? ""));

/** True for loopback, private, link-local, CGNAT, multicast and reserved addresses. */
export function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (net.isIPv6(address)) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
    return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith("ff");
  }
  return true;
}

/** True when the TCP peer of this request is this machine (127.0.0.0/8 or ::1). */
export function isLoopbackPeer(req) {
  const peer = String(req.socket?.remoteAddress ?? "").toLowerCase().replace(/^::ffff:/, "");
  return peer === "::1" || (net.isIPv4(peer) && peer.startsWith("127."));
}

function frame(type, stream, payload) {
  const out = Buffer.allocUnsafe(5 + (payload?.length ?? 0));
  out[0] = type;
  out.writeUInt32LE(stream >>> 0, 1);
  if (payload) payload.copy ? payload.copy(out, 5) : out.set(payload, 5);
  return out;
}
const continueFrame = (stream, credit) => { const b = Buffer.alloc(4); b.writeUInt32LE(credit); return frame(TYPE.CONTINUE, stream, b); };
const closeFrame = (stream, reason) => frame(TYPE.CLOSE, stream, Buffer.from([reason]));

function reasonFor(error) {
  switch (error?.code) {
    case "ECONNREFUSED": return REASON.REFUSED;
    case "ETIMEDOUT": return REASON.TIMEOUT;
    case "ENOTFOUND": case "EAI_AGAIN": case "EHOSTUNREACH": case "ENETUNREACH": return REASON.UNREACHABLE;
    default: return REASON.NETWORK;
  }
}

/**
 * @param {{ allowPrivate?: boolean, allowedHosts?: string[], log?: (line: string) => void }} [options]
 */
export function createRelay(options = {}) {
  const allowPrivate = options.allowPrivate ?? truthy(process.env.RICEDOS_RELAY_PRIVATE);
  const allowedHosts = new Set(["localhost", "127.0.0.1", "[::1]", "::1",
    ...(options.allowedHosts ?? []), ...String(process.env.RICEDOS_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean)]);
  const anyHost = allowedHosts.has("*");
  const log = options.log ?? (() => {});
  const resolvers = dns.getServers().filter((s) => net.isIPv4(s));
  const resolver = resolvers[0] ?? "1.1.1.1";
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 * 1024 });
  const stats = { sessions: 0, streams: 0, bytesUp: 0, bytesDown: 0 };

  const hostAllowed = (req, upgrade = false) => {
    const host = String(req.headers.host ?? "");
    const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
    if (!anyHost && !allowedHosts.has(name)) return false;
    const origin = req.headers.origin;
    // Browsers always send Origin on a WebSocket upgrade (but not on a same-origin GET,
    // such as the discovery request). An upgrade without one is a script, not a RicedOS
    // page: allow it only from this machine (the Node test harness, local CLI tools), so
    // a public deployment is not a free proxy for scripts.
    if (!origin) return !upgrade || isLoopbackPeer(req);
    try { return new URL(origin).host === host; } catch { return false; }
  };

  /** Resolve and vet a destination. Returns an IP address or throws a Wisp close reason. */
  async function destination(hostname, port, type) {
    if (!hostname || hostname.length > 253 || !(port > 0 && port < 65536)) throw REASON.INVALID;
    let address = hostname.replace(/^\[|\]$/g, "");
    if (!net.isIP(address)) {
      try { address = (await dns.promises.lookup(address, { family: 4 })).address; }
      catch { throw REASON.UNREACHABLE; }
    }
    // DNS to the host's own resolver is always allowed, even when it is a LAN address.
    const dnsException = type === STREAM.UDP && port === 53 && resolvers.includes(address);
    if (!allowPrivate && !dnsException && isPrivateAddress(address)) throw REASON.BLOCKED;
    return address;
  }

  wss.on("connection", (ws) => {
    stats.sessions++;
    /** @type {Map<number, any>} */
    const streams = new Map();
    let paused = false;
    const send = (data) => {
      if (ws.readyState !== ws.OPEN) return;
      ws.send(data);
      if (!paused && ws.bufferedAmount > HIGH_WATER) {
        paused = true;
        for (const s of streams.values()) s.socket?.pause?.();
        const resume = setInterval(() => {
          if (ws.readyState !== ws.OPEN || ws.bufferedAmount < LOW_WATER) {
            clearInterval(resume);
            paused = false;
            for (const s of streams.values()) s.socket?.resume?.();
          }
        }, 20);
      }
    };
    const close = (id, reason, notify = true) => {
      const stream = streams.get(id);
      if (!stream) return;
      streams.delete(id);
      stats.streams--;
      try { stream.type === STREAM.TCP ? stream.socket?.destroy() : stream.socket?.close(); } catch { /* already closed */ }
      if (notify) send(closeFrame(id, reason));
    };

    send(continueFrame(0, BUFFER_PACKETS));

    async function connect(id, type, port, hostname) {
      if (streams.has(id) || streams.size >= MAX_STREAMS || (type !== STREAM.TCP && type !== STREAM.UDP)) {
        send(closeFrame(id, REASON.INVALID));
        return;
      }
      const stream = { type, socket: null, queue: [], sinceContinue: 0, draining: false };
      streams.set(id, stream);
      stats.streams++;
      let address;
      try { address = await destination(hostname, port, type); }
      catch (reason) {
        log(`refused ${type === STREAM.TCP ? "tcp" : "udp"} ${hostname}:${port} (${reason === REASON.BLOCKED ? "private address" : "unresolvable"})`);
        close(id, typeof reason === "number" ? reason : REASON.UNREACHABLE);
        return;
      }
      if (streams.get(id) !== stream) return; // closed while resolving
      if (type === STREAM.TCP) {
        const socket = net.connect({ host: address, port, noDelay: true });
        stream.socket = socket;
        socket.setTimeout(30_000, () => { if (socket.connecting) { socket.destroy(); close(id, REASON.TIMEOUT); } });
        // RicedOS extension: a CONTINUE right after connecting tells the client the remote
        // accepted, so the guest sees "connection refused" instead of an empty reply.
        socket.on("connect", () => { socket.setTimeout(0); send(continueFrame(id, BUFFER_PACKETS)); });
        socket.on("data", (chunk) => { stats.bytesDown += chunk.length; send(frame(TYPE.DATA, id, chunk)); });
        socket.on("drain", () => {
          if (stream.draining) { stream.draining = false; stream.sinceContinue = 0; send(continueFrame(id, BUFFER_PACKETS)); }
        });
        socket.on("error", (error) => close(id, reasonFor(error)));
        socket.on("close", () => close(id, REASON.VOLUNTARY));
        if (paused) socket.pause();
      } else {
        // Unconnected socket: connect() is asynchronous and drops datagrams sent before it
        // completes. Replies are filtered to the stream's peer instead.
        const socket = dgram.createSocket("udp4");
        stream.socket = socket;
        stream.peer = { address, port };
        socket.on("message", (message, from) => {
          if (from.address !== address || from.port !== port) return;
          stats.bytesDown += message.length;
          send(frame(TYPE.DATA, id, message));
        });
        socket.on("error", (error) => close(id, reasonFor(error)));
      }
      for (const data of stream.queue.splice(0)) write(id, stream, data);
    }

    function write(id, stream, data) {
      stats.bytesUp += data.length;
      if (stream.type === STREAM.UDP) {
        try { stream.socket.send(data, stream.peer.port, stream.peer.address); } catch { /* closed */ }
        return;
      }
      // An empty DATA packet is RicedOS's half-close: the guest sent FIN but still reads.
      if (data.length === 0) { stream.socket.end(); return; }
      const flushed = stream.socket.write(data);
      stream.sinceContinue++;
      if (!flushed) stream.draining = true;
      else if (stream.sinceContinue >= BUFFER_PACKETS / 2) { stream.sinceContinue = 0; send(continueFrame(id, BUFFER_PACKETS)); }
    }

    ws.on("message", (raw, isBinary) => {
      if (!isBinary || raw.length < 5) return;
      const packet = Buffer.isBuffer(raw) ? raw : Buffer.concat(raw);
      const type = packet[0];
      const id = packet.readUInt32LE(1);
      if (type === TYPE.CONNECT && packet.length >= 8) {
        void connect(id, packet[5], packet.readUInt16LE(6), packet.subarray(8).toString("utf8"));
      } else if (type === TYPE.DATA) {
        const stream = streams.get(id);
        if (!stream) return;
        const data = packet.subarray(5);
        // Sockets buffer writes while connecting; only the DNS lookup needs a queue.
        if (!stream.socket) stream.queue.push(data);
        else write(id, stream, data);
      } else if (type === TYPE.CONTINUE && packet.length >= 9) {
        // RicedOS extension: the client pauses (0) or resumes (>0) reading from the remote
        // while the guest still has megabytes of earlier data to consume.
        const stream = streams.get(id);
        if (stream?.type === STREAM.TCP && stream.socket) packet.readUInt32LE(5) === 0 ? stream.socket.pause() : stream.socket.resume();
      } else if (type === TYPE.CLOSE) {
        close(id, REASON.VOLUNTARY, false);
      }
      // INFO (Wisp v2 handshake) is ignored: we speak v1, which every client supports.
    });
    ws.on("close", () => {
      stats.sessions--;
      for (const id of [...streams.keys()]) close(id, REASON.VOLUNTARY, false);
    });
    ws.on("error", () => ws.terminate());
  });

  return {
    stats,
    allowPrivate,
    /** Handle an HTTP upgrade. Returns false when the request is not for the relay. */
    upgrade(req, socket, head) {
      const path = (req.url ?? "").split("?")[0];
      if (path !== RELAY_PATH && path !== RELAY_PATH.slice(0, -1)) return false;
      if (!hostAllowed(req, true)) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return true;
      }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
      return true;
    },
    /** Connect-style middleware that answers the relay discovery request. */
    middleware(req, res, next) {
      if ((req.url ?? "").split("?")[0] !== INFO_PATH) return next();
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      if (!hostAllowed(req)) { res.statusCode = 403; res.end("{}"); return; }
      res.end(JSON.stringify({ protocol: "wisp", version: 1, path: RELAY_PATH, resolver, allowPrivate, extensions: ["connect-ack", "half-close", "pause"] }));
    },
    close() { for (const client of wss.clients) client.terminate(); wss.close(); },
  };
}

/** Attach the relay to a Node HTTP server (Vite dev/preview or the production server). */
export function attachRelay(httpServer, options) {
  const relay = createRelay(options);
  httpServer.on("upgrade", (req, socket, head) => { relay.upgrade(req, socket, head); });
  return relay;
}

// Guest networking.
//
// v86's FetchNetworkAdapter terminates the guest's Ethernet in JavaScript: it answers ARP,
// DHCP, ICMP echo and NTP, and runs a TCP state machine per connection. RicedOS keeps that
// stack and decides where each flow goes:
//
//   relay  TCP and UDP leave through a Wisp relay. By default this is the RicedOS server
//          itself (/wisp/), so apt, pip, git, curl https://, ssh and DNS all work.
//   fetch  v86's own behaviour: HTTP on port 80 through the browser's fetch().
//   off    Nothing leaves the browser.
//
// In every mode the desktop can open TCP connections *into* the guest (`connect`), which
// is how web servers running in Linux are previewed in a desktop window.
//
// This file must stay erasable TypeScript with no runtime imports: the Node test harness
// imports it directly.

export type NetMode = "off" | "fetch" | "relay";
export interface NetOptions {
  mode: NetMode;
  /** ws://, wss://, wisp:// or wisps:// URL of a Wisp relay. */
  relayUrl?: string;
  /** The relay is a RicedOS server: it acknowledges connects, supports half-close and pause. */
  extended?: boolean;
  /** Upstream DNS server for the guest (reached through the relay). */
  resolver?: string;
  /** TCP to the gateway (192.168.86.1:port) reaches localhost:port on the relay's machine. */
  hostLoopback?: boolean;
}
export interface NetStatus {
  mode: NetMode;
  state: "off" | "connecting" | "online" | "offline";
  relay: string;
  address: string;
  error: string;
  bytesIn: number;
  bytesOut: number;
  connections: number;
  dnsQueries: number;
}

interface TcpPacket { eth: { src: Uint8Array }; ipv4: { dest: Uint8Array; src: Uint8Array }; tcp: { seq: number; dport: number; sport: number } }
export interface TcpConn {
  tuple: string;
  sport: number;
  dport: number;
  state: string;
  last: TcpPacket;
  hsrc: Uint8Array;
  psrc: Uint8Array;
  hdest: Uint8Array;
  pdest: Uint8Array;
  send_buffer: { length: number };
  on(event: "data" | "connect" | "close" | "shutdown", handler: (data?: Uint8Array) => void): void;
  accept(packet?: TcpPacket): void;
  write(data: Uint8Array): void;
  close(): void;
  release(): void;
}
export interface FakeAdapter {
  tcp_conn: Record<string, TcpConn>;
  router_ip: Uint8Array;
  router_mac: Uint8Array;
  vm_ip: Uint8Array;
  vm_mac: Uint8Array;
  on_tcp_connection?: (conn: TcpConn, packet: TcpPacket) => boolean;
  send(frame: Uint8Array): void;
  receive(frame: Uint8Array): void;
  connect(port: number): TcpConn;
  bus: { listeners: Record<string, { fn: unknown; this_value: unknown }[]> };
}

// ---- Wisp v1 client ----------------------------------------------------------------------

const WISP = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4 };
const TCP = 1, UDP = 2;
const CLOSE_REASONS: Record<number, string> = {
  0x02: "closed", 0x03: "network error", 0x41: "invalid request", 0x42: "host unreachable",
  0x43: "timed out", 0x44: "connection refused", 0x47: "timed out", 0x48: "blocked by the relay",
  0x49: "throttled by the relay",
};

interface WispStream {
  id: number;
  type: number;
  credit: number;
  queue: Uint8Array[];
  connected: boolean;
  closed: boolean;
  ondata: (data: Uint8Array) => void;
  onconnect: () => void;
  onclose: (reason: number) => void;
}

class WispClient {
  state: "connecting" | "online" | "offline" = "offline";
  error = "";
  bytesIn = 0;
  bytesOut = 0;
  private ws: WebSocket | null = null;
  private streams = new Map<number, WispStream>();
  private nextId = 1;
  private initialCredit = 0;
  private waiting: (() => void)[] = [];
  private retry = 1000;
  private stopped = false;
  private url: string;
  private extended: boolean;
  private onstate: () => void;

  constructor(url: string, extended: boolean, onstate: () => void) {
    this.url = url.replace(/^wisp:\/\//, "ws://").replace(/^wisps:\/\//, "wss://");
    this.extended = extended;
    this.onstate = onstate;
    this.start();
  }

  private start() {
    if (this.stopped) return;
    this.state = "connecting";
    this.onstate();
    let ws: WebSocket;
    try { ws = new WebSocket(this.url); }
    catch (error) { this.fail(error instanceof Error ? error.message : String(error)); return; }
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onmessage = (event) => this.receive(new Uint8Array(event.data as ArrayBuffer));
    ws.onerror = () => { this.error = "Could not reach the network relay."; };
    ws.onclose = () => { if (this.ws === ws) this.fail(this.error || "The network relay closed the connection."); };
  }

  private fail(message: string) {
    this.ws = null;
    this.error = message;
    this.state = "offline";
    for (const stream of [...this.streams.values()]) this.finish(stream, 0x03);
    this.onstate();
    if (!this.stopped) {
      setTimeout(() => this.start(), this.retry);
      this.retry = Math.min(this.retry * 2, 15_000);
    }
  }

  /** Resolves true once the relay has said hello (or false after `timeout`). */
  ready(timeout = 8000): Promise<boolean> {
    if (this.state === "online") return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); resolve(this.state === "online"); };
      const timer = setTimeout(() => { this.waiting = this.waiting.filter((w) => w !== done); resolve(false); }, timeout);
      this.waiting.push(done);
    });
  }

  private receive(packet: Uint8Array) {
    if (packet.length < 5) return;
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    const id = view.getUint32(1, true);
    const stream = this.streams.get(id);
    switch (packet[0]) {
      case WISP.DATA:
        if (!stream) return;
        this.bytesIn += packet.length - 5;
        if (!stream.connected) this.connected(stream);
        stream.ondata(packet.subarray(5));
        break;
      case WISP.CONTINUE: {
        const credit = packet.length >= 9 ? view.getUint32(5, true) : 0;
        if (id === 0) {
          this.initialCredit = credit;
          if (this.state !== "online") {
            this.state = "online";
            this.error = "";
            this.retry = 1000;
            this.onstate();
            for (const resolve of this.waiting.splice(0)) resolve();
          }
          return;
        }
        if (!stream) return;
        stream.credit = credit;
        if (!stream.connected) this.connected(stream);
        this.flush(stream);
        break;
      }
      case WISP.CLOSE:
        if (stream) this.finish(stream, packet[5] ?? 0x02);
        break;
    }
  }

  private connected(stream: WispStream) {
    stream.connected = true;
    stream.onconnect();
  }

  private finish(stream: WispStream, reason: number) {
    if (stream.closed) return;
    stream.closed = true;
    this.streams.delete(stream.id);
    stream.onclose(reason);
  }

  private frame(type: number, id: number, payload: Uint8Array) {
    const out = new Uint8Array(5 + payload.length);
    out[0] = type;
    new DataView(out.buffer).setUint32(1, id, true);
    out.set(payload, 5);
    return out;
  }

  private flush(stream: WispStream) {
    while (stream.queue.length && (stream.type === UDP || stream.credit > 0) && this.ws?.readyState === WebSocket.OPEN) {
      const data = stream.queue.shift()!;
      this.ws.send(this.frame(WISP.DATA, stream.id, data));
      this.bytesOut += data.length;
      if (stream.type === TCP) stream.credit--;
    }
  }

  open(type: number, host: string, port: number, handlers: Pick<WispStream, "ondata" | "onconnect" | "onclose">): WispStream {
    const stream: WispStream = { id: this.nextId++, type, credit: this.initialCredit, queue: [], connected: false, closed: false, ...handlers };
    this.streams.set(stream.id, stream);
    const send = () => {
      if (stream.closed) return;
      if (this.state !== "online" || !this.ws) { this.finish(stream, 0x42); return; }
      const name = new TextEncoder().encode(host);
      const payload = new Uint8Array(3 + name.length);
      payload[0] = type;
      new DataView(payload.buffer).setUint16(1, port, true);
      payload.set(name, 3);
      this.ws.send(this.frame(WISP.CONNECT, stream.id, payload));
      // Plain Wisp servers do not acknowledge a connect, so treat it as open right away.
      if (!this.extended || type === UDP) this.connected(stream);
    };
    if (this.state === "online") send();
    else void this.ready().then(send);
    return stream;
  }

  send(stream: WispStream, data: Uint8Array) {
    if (stream.closed) return;
    stream.queue.push(data);
    this.flush(stream);
  }

  /** Our FIN: the RicedOS relay half-closes on an empty DATA packet; plain Wisp has no half-close. */
  shutdown(stream: WispStream) {
    if (this.extended) this.send(stream, new Uint8Array(0));
    else this.close(stream);
  }

  /** Ask a RicedOS relay to stop or resume reading from the remote socket. */
  pause(stream: WispStream, paused: boolean) {
    if (!this.extended || stream.closed || this.ws?.readyState !== WebSocket.OPEN) return;
    const credit = new Uint8Array(4);
    new DataView(credit.buffer).setUint32(0, paused ? 0 : 1, true);
    this.ws.send(this.frame(WISP.CONTINUE, stream.id, credit));
  }

  close(stream: WispStream, reason = 0x02) {
    if (stream.closed) return;
    stream.closed = true;
    this.streams.delete(stream.id);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(this.frame(WISP.CLOSE, stream.id, new Uint8Array([reason])));
  }

  get openStreams() { return this.streams.size; }

  stop() {
    this.stopped = true;
    this.ws?.close();
    this.ws = null;
  }
}

// ---- Packet helpers ----------------------------------------------------------------------

function checksum(bytes: Uint8Array, start: number, length: number, initial = 0) {
  let sum = initial;
  for (let i = 0; i + 1 < length; i += 2) sum += (bytes[start + i] << 8) | bytes[start + i + 1];
  if (length & 1) sum += bytes[start + length - 1] << 8;
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
}

let ipId = 1;
function ipv4Frame(srcMac: Uint8Array, dstMac: Uint8Array, srcIp: Uint8Array, dstIp: Uint8Array, proto: number, body: Uint8Array) {
  const frame = new Uint8Array(14 + 20 + body.length);
  const view = new DataView(frame.buffer);
  frame.set(dstMac, 0);
  frame.set(srcMac, 6);
  view.setUint16(12, 0x0800);
  frame[14] = 0x45;
  view.setUint16(16, 20 + body.length);
  view.setUint16(18, ipId++ & 0xffff);
  view.setUint16(20, 0x4000);
  frame[22] = 64;
  frame[23] = proto;
  frame.set(srcIp, 26);
  frame.set(dstIp, 30);
  view.setUint16(24, checksum(frame, 14, 20));
  frame.set(body, 34);
  return frame;
}

function pseudoSum(srcIp: Uint8Array, dstIp: Uint8Array, proto: number, length: number) {
  return ((srcIp[0] << 8) | srcIp[1]) + ((srcIp[2] << 8) | srcIp[3]) + ((dstIp[0] << 8) | dstIp[1]) + ((dstIp[2] << 8) | dstIp[3]) + proto + length;
}

function udpFrame(srcMac: Uint8Array, dstMac: Uint8Array, srcIp: Uint8Array, dstIp: Uint8Array, sport: number, dport: number, payload: Uint8Array) {
  const udp = new Uint8Array(8 + payload.length);
  const view = new DataView(udp.buffer);
  view.setUint16(0, sport);
  view.setUint16(2, dport);
  view.setUint16(4, udp.length);
  udp.set(payload, 8);
  view.setUint16(6, checksum(udp, 0, udp.length, pseudoSum(srcIp, dstIp, 17, udp.length)) || 0xffff);
  return ipv4Frame(srcMac, dstMac, srcIp, dstIp, 17, udp);
}

/** RST+ACK answering a SYN: the guest sees "connection refused" at once. */
function tcpReset(conn: TcpConn, synSeq: number) {
  const tcp = new Uint8Array(20);
  const view = new DataView(tcp.buffer);
  view.setUint16(0, conn.sport);
  view.setUint16(2, conn.dport);
  view.setUint32(4, 0);
  view.setUint32(8, (synSeq + 1) >>> 0);
  tcp[12] = 5 << 4;
  tcp[13] = 0x14;
  view.setUint16(16, checksum(tcp, 0, 20, pseudoSum(conn.psrc, conn.pdest, 6, 20)));
  return ipv4Frame(conn.hsrc, conn.hdest, conn.psrc, conn.pdest, 6, tcp);
}

/** A DNS reply with only a response code (REFUSED by default), for when there is no network. */
function dnsFailure(query: Uint8Array, rcode = 5) {
  const reply = query.slice();
  if (reply.length < 12) return reply;
  reply[2] = 0x80 | (query[2] & 0x01); // QR, keep RD
  reply[3] = 0x80 | rcode;            // RA + rcode
  reply.fill(0, 6, 12);               // no answer, authority or additional records
  return reply;
}

const ipString = (bytes: Uint8Array) => Array.from(bytes).join(".");
const sameIp = (a: Uint8Array, b: Uint8Array) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

// ---- Guest network ---------------------------------------------------------------------

const PAUSE_ABOVE = 4 * 1024 * 1024;
const RESUME_BELOW = 1024 * 1024;

export class GuestNetwork {
  readonly status: NetStatus;
  private relay: WispClient | null = null;
  private udpFlows = new Map<string, { stream: WispStream; idle: ReturnType<typeof setTimeout> | undefined }>();
  private pending = new Map<string, TcpConn>();
  private paused = new Set<{ conn: TcpConn; stream: WispStream }>();
  private pauseTimer: ReturnType<typeof setInterval> | undefined;
  private adapter: FakeAdapter;
  private resolver: string;
  private hostLoopback: boolean;
  private onchange: () => void;

  constructor(adapter: FakeAdapter, options: NetOptions, onchange: () => void = () => {}) {
    this.adapter = adapter;
    this.onchange = onchange;
    this.resolver = options.resolver || "1.1.1.1";
    this.hostLoopback = !!options.hostLoopback;
    const mode: NetMode = options.mode === "relay" && options.relayUrl ? "relay" : options.mode === "fetch" ? "fetch" : "off";
    this.status = {
      mode, state: mode === "off" ? "off" : mode === "fetch" ? "online" : "connecting",
      relay: mode === "relay" ? options.relayUrl! : "", address: ipString(adapter.vm_ip), error: "",
      bytesIn: 0, bytesOut: 0, connections: 0, dnsQueries: 0,
    };
    if (mode !== "fetch") {
      // Drop v86's port-80 fetch() handler; flows are routed below instead.
      const listeners = adapter.bus.listeners["tcp-connection"];
      if (listeners) adapter.bus.listeners["tcp-connection"] = listeners.filter((l) => l.this_value !== adapter);
      adapter.on_tcp_connection = (conn, packet) => this.outbound(conn, packet);
    }
    if (mode === "relay") this.relay = new WispClient(options.relayUrl!, !!options.extended, () => this.relayChanged());

    const send = adapter.send.bind(adapter);
    adapter.send = (frame: Uint8Array) => {
      // Learn the guest's MAC from its traffic; inbound connections are addressed to it.
      if (frame.length >= 12 && adapter.vm_mac.every((b) => b === 0)) adapter.vm_mac = frame.slice(6, 12);
      if (!this.udp(frame)) send(frame);
    };
  }

  private relayChanged() {
    const relay = this.relay;
    if (!relay) return; // still constructing
    this.status.state = relay.state;
    this.status.error = relay.state === "online" ? "" : relay.error;
    this.changed();
  }

  private changed() {
    if (this.relay) {
      this.status.bytesIn = this.relay.bytesIn;
      this.status.bytesOut = this.relay.bytesOut;
      this.status.connections = this.relay.openStreams;
    }
    this.onchange();
  }

  // -- TCP from the guest ------------------------------------------------------------------

  private outbound(conn: TcpConn, packet: TcpPacket): boolean {
    const relay = this.relay;
    const tuple = conn.tuple;
    const existing = this.pending.get(tuple);
    if (existing) {
      // A retransmitted SYN while the relay is still connecting: keep one stream.
      existing.last = conn.last;
      this.adapter.tcp_conn[tuple] = existing;
      return true;
    }
    if (!relay) return false; // v86 answers with RST
    const synSeq = packet.tcp.seq;
    let host = ipString(packet.ipv4.dest);
    const port = conn.sport;
    if (sameIp(packet.ipv4.dest, this.adapter.router_ip)) {
      if (port === 53) host = this.resolver; // DNS over TCP (large answers) goes to the real resolver
      else if (this.hostLoopback) host = "127.0.0.1";
      else return false;
    }
    this.adapter.tcp_conn[tuple] = conn; // placeholder until the relay connects
    this.pending.set(tuple, conn);
    let accepted = false;
    const stream = relay.open(TCP, host, port, {
      onconnect: () => {
        const current = this.pending.get(tuple) ?? conn;
        this.pending.delete(tuple);
        if (current.state === "closed") { relay.close(stream); return; }
        accepted = true;
        current.on("data", (data) => { if (data?.length) relay.send(stream, data.slice()); });
        current.on("shutdown", () => relay.shutdown(stream));
        current.on("close", () => relay.close(stream));
        current.accept(current.last);
        this.changed();
      },
      ondata: (data) => {
        const current = this.pending.get(tuple) ?? conn;
        current.write(data.slice());
        if (current.send_buffer.length > PAUSE_ABOVE) this.pauseWhileFull(current, stream);
        this.changed();
      },
      onclose: (reason) => {
        const current = this.pending.get(tuple) ?? conn;
        this.pending.delete(tuple);
        if (!accepted) {
          if (this.adapter.tcp_conn[tuple] === current) delete this.adapter.tcp_conn[tuple];
          this.adapter.receive(tcpReset(current, synSeq));
          if (reason !== 0x02 && reason !== 0x44) this.note(`${host}:${port}: ${CLOSE_REASONS[reason] ?? "failed"}`);
        } else current.close();
        this.changed();
      },
    });
    return true;
  }

  /** Back-pressure: pause the remote while the guest has megabytes still to read. */
  private pauseWhileFull(conn: TcpConn, stream: WispStream) {
    for (const e of this.paused) if (e.stream === stream) return;
    this.paused.add({ conn, stream });
    this.relay?.pause(stream, true);
    this.pauseTimer ??= setInterval(() => {
      for (const e of [...this.paused]) {
        if (e.stream.closed || e.conn.state === "closed" || e.conn.send_buffer.length < RESUME_BELOW) {
          this.paused.delete(e);
          this.relay?.pause(e.stream, false);
        }
      }
      if (!this.paused.size) { clearInterval(this.pauseTimer); this.pauseTimer = undefined; }
    }, 25);
  }

  private note(message: string) {
    this.status.error = message;
    this.onchange();
  }

  // -- UDP from the guest ------------------------------------------------------------------

  /** Returns true when the frame was handled here. */
  private udp(frame: Uint8Array): boolean {
    if (frame.length < 42 || frame[12] !== 0x08 || frame[13] !== 0x00) return false;
    const ihl = (frame[14] & 0x0f) * 4;
    if (frame[23] !== 17 || frame.length < 14 + ihl + 8) return false;
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const offset = 14 + ihl;
    const sport = view.getUint16(offset);
    const dport = view.getUint16(offset + 2);
    const length = view.getUint16(offset + 4);
    if (dport === 67 || dport === 123 || dport === 8) return false; // DHCP, NTP, echo: v86 answers
    const srcIp = frame.slice(26, 30);
    const dstIp = frame.slice(30, 34);
    const guestMac = frame.slice(6, 12);
    const payload = frame.slice(offset + 8, offset + Math.max(8, Math.min(length, frame.length - offset)));
    const toRouter = sameIp(dstIp, this.adapter.router_ip);
    const isDns = dport === 53;
    if (isDns) this.status.dnsQueries++;
    if (this.status.mode === "fetch") return false; // v86's static DNS: fetch() resolves names
    const reply = (data: Uint8Array) => this.adapter.receive(udpFrame(this.adapter.router_mac, guestMac, dstIp, srcIp, dport, sport, data));
    if (!this.relay || this.relay.state === "offline") {
      if (isDns) reply(dnsFailure(payload, this.relay ? 2 : 5));
      return true;
    }
    if (toRouter && !isDns) return true;
    const host = toRouter ? this.resolver : ipString(dstIp);
    const key = `${sport}>${host}:${dport}`;
    let flow = this.udpFlows.get(key);
    if (!flow) {
      const stream = this.relay.open(UDP, host, dport, {
        onconnect: () => {},
        ondata: (data) => { reply(data.slice()); this.changed(); },
        onclose: () => { const f = this.udpFlows.get(key); if (f?.stream === stream) { clearTimeout(f.idle); this.udpFlows.delete(key); } },
      });
      flow = { stream, idle: undefined };
      this.udpFlows.set(key, flow);
    }
    clearTimeout(flow.idle);
    const current = flow;
    current.idle = setTimeout(() => { this.relay?.close(current.stream); this.udpFlows.delete(key); }, isDns ? 10_000 : 60_000);
    this.relay.send(flow.stream, payload);
    return true;
  }

  // -- TCP into the guest (previews) --------------------------------------------------------

  /** Open a TCP connection to a port the guest listens on. */
  connect(port: number, handlers: { data: (bytes: Uint8Array) => void; end: () => void }): Promise<{ write(data: Uint8Array): void; close(): void }> {
    return new Promise((resolve, reject) => {
      let conn: TcpConn;
      try { conn = this.adapter.connect(port); }
      catch (error) { reject(error); return; }
      let open = false;
      const timer = setTimeout(() => { if (!open) { conn.release(); reject(new Error(`Nothing answered on port ${port}.`)); } }, 5000);
      conn.on("connect", () => {
        open = true;
        clearTimeout(timer);
        resolve({ write: (data) => conn.write(data), close: () => conn.close() });
      });
      conn.on("data", (data) => data && handlers.data(data.slice()));
      conn.on("shutdown", () => { handlers.end(); conn.close(); });
      conn.on("close", () => {
        if (!open) { clearTimeout(timer); reject(new Error(`Nothing is listening on port ${port} in Linux.`)); }
        else handlers.end();
      });
    });
  }

  destroy() {
    this.relay?.stop();
    clearInterval(this.pauseTimer);
  }
}

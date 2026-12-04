// Host side of the RicedOS guest agent protocol (see src/guest/agent.py).
// Pure TypeScript with erasable syntax only, so Node tests can import it directly.

export const FRAME = {
  OPEN: 1, DATA: 2, RESIZE: 3, CLOSE: 4, REQUEST: 5, ATTACH: 6, PING: 7, SYNC: 8, CONNECT: 9, REPLY: 10,
  HELLO: 0x80, CREDIT: 0x81, OUTPUT: 0x82, OPENED: 0x83, EXIT: 0x84, RESPONSE: 0x85, PONG: 0x86, LOG: 0x87, EVENT: 0x88,
} as const;
const HEADER = 9;
/** v86 delivers each host chunk into one 4 KiB guest buffer and drops it if none is free. */
const CHUNK = 4096;

export interface AgentTransport {
  send(bytes: Uint8Array): void;
  listen(receive: (bytes: Uint8Array) => void): () => void;
  /** Number of free guest receive buffers right now. */
  capacity(): number;
}
export interface AgentHello { version: number; pid: number; python: string; native?: boolean; sessions: { id: number; pid: number }[] }
export interface SessionOptions { cols: number; rows: number; cwd?: string; user?: string; command?: string[] }
export interface ExitInfo { status: number; signal?: number; error?: string; missing?: boolean }
export interface AgentSession {
  readonly id: number;
  pid: number;
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  close(): void;
  /** Ask the guest to replay the last 64 KiB of output. */
  attach(): void;
  onData: (bytes: Uint8Array) => void;
  onOpen: (info: { pid: number; cwd: string }) => void;
  onExit: (info: ExitInfo) => void;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function frame(type: number, channel: number, payload: Uint8Array = new Uint8Array(0)) {
  const out = new Uint8Array(HEADER + payload.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, type);
  view.setUint32(1, channel, true);
  view.setUint32(5, payload.length, true);
  out.set(payload, HEADER);
  return out;
}

/** Offset of a plausible HELLO frame (type 0x80, channel 0, JSON payload), or -1. */
function findHello(bytes: Uint8Array) {
  for (let i = 0; i + HEADER < bytes.length; i++) {
    if (bytes[i] !== FRAME.HELLO || bytes[i + 1] || bytes[i + 2] || bytes[i + 3] || bytes[i + 4]) continue;
    const length = bytes[i + 5] | (bytes[i + 6] << 8);
    if (bytes[i + 7] || bytes[i + 8] || length < 2 || length > 4096) continue;
    if (bytes[i + HEADER] === 0x7b /* { */) return i;
  }
  return -1;
}

export class AgentClient {
  private transport: AgentTransport;
  private unlisten: () => void;
  private pending = new Uint8Array(0);
  private queue: Uint8Array[] = [];
  private queued = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private sessions = new Map<number, AgentSession>();
  private requests = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private nextChannel = 1;
  private helloWaiters: ((hello: AgentHello) => void)[] = [];
  hello: AgentHello | null = null;
  /** Called when the guest agent (re)starts. A restart ends every open session. */
  onHello: (hello: AgentHello, restarted: boolean) => void = () => {};
  /** Unsolicited messages from Linux: listening ports, `ricedos` commands. */
  onEvent: (event: { type: string; [key: string]: unknown }) => void = () => {};
  bytesIn = 0;
  bytesOut = 0;

  constructor(transport: AgentTransport) {
    this.transport = transport;
    this.unlisten = transport.listen((bytes) => this.receive(bytes));
    this.sync();
  }
  /** Ask the agent to (re)announce itself, in case its HELLO came before we listened. */
  private sync() {
    if (this.hello || this.disposed) return;
    if (this.transport.capacity() > 0) this.transport.send(frame(FRAME.SYNC, 0));
    setTimeout(() => this.sync(), 500);
  }
  private disposed = false;
  dispose() {
    this.disposed = true;
    this.unlisten();
    for (const request of this.requests.values()) { clearTimeout(request.timer); request.reject(new Error('The agent connection closed.')); }
    this.requests.clear();
  }
  ready(timeoutMs = 120_000): Promise<AgentHello> {
    if (this.hello) return Promise.resolve(this.hello);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The RicedOS guest agent did not start.')), timeoutMs);
      this.helloWaiters.push((hello) => { clearTimeout(timer); resolve(hello); });
    });
  }

  // ---- Outgoing, with credit-based flow control ----------------------------
  private enqueue(bytes: Uint8Array) {
    this.queue.push(bytes);
    this.queued += bytes.length;
    this.pump();
  }
  private pump() {
    if (!this.hello || this.retry) return;
    let free = this.transport.capacity();
    while (free > 0 && this.queued > 0) {
      free--;
      const size = Math.min(CHUNK, this.queued);
      const chunk = new Uint8Array(size);
      let filled = 0;
      while (filled < size) {
        const head = this.queue[0];
        const take = Math.min(head.length, size - filled);
        chunk.set(head.subarray(0, take), filled);
        filled += take;
        if (take === head.length) this.queue.shift();
        else this.queue[0] = head.subarray(take);
      }
      this.queued -= size;
      this.bytesOut += size;
      this.transport.send(chunk);
    }
    // The guest returns buffers as its TTY layer drains them; try again shortly.
    if (this.queued > 0) this.retry = setTimeout(() => { this.retry = null; this.pump(); }, 4);
  }

  // ---- Incoming ---------------------------------------------------------------
  private receive(bytes: Uint8Array) {
    this.bytesIn += bytes.length;
    if (this.pending.length) {
      const joined = new Uint8Array(this.pending.length + bytes.length);
      joined.set(this.pending);
      joined.set(bytes, this.pending.length);
      bytes = joined;
    }
    let offset = 0;
    if (!this.hello) {
      // Until the agent has announced itself, anything else on the line is noise
      // (for example probes echoed before the guest put its TTY in raw mode).
      const start = findHello(bytes);
      if (start < 0) { this.pending = bytes.slice(Math.max(0, bytes.length - HEADER)); return; }
      offset = start;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    while (bytes.length - offset >= HEADER) {
      const type = view.getUint8(offset);
      const channel = view.getUint32(offset + 1, true);
      const length = view.getUint32(offset + 5, true);
      if (bytes.length - offset - HEADER < length) break;
      const payload = bytes.subarray(offset + HEADER, offset + HEADER + length);
      offset += HEADER + length;
      try { this.dispatch(type, channel, payload); }
      catch (error) { console.error('RicedOS agent frame failed', error); }
    }
    this.pending = offset < bytes.length ? bytes.slice(offset) : new Uint8Array(0);
  }
  private json<T>(payload: Uint8Array): T { return JSON.parse(decoder.decode(payload)) as T; }
  private dispatch(type: number, channel: number, payload: Uint8Array) {
    if (type === FRAME.OUTPUT) {
      this.sessions.get(channel)?.onData(payload.slice());
    } else if (type === FRAME.OPENED) {
      const session = this.sessions.get(channel);
      if (session) { const info = this.json<{ pid: number; cwd: string }>(payload); session.pid = info.pid; session.onOpen(info); }
    } else if (type === FRAME.EXIT) {
      const session = this.sessions.get(channel);
      if (session) { this.sessions.delete(channel); session.onExit(this.json<ExitInfo>(payload)); }
    } else if (type === FRAME.RESPONSE) {
      const request = this.requests.get(channel);
      if (!request) return;
      this.requests.delete(channel);
      clearTimeout(request.timer);
      const result = this.json<{ ok: boolean; value?: unknown; error?: string }>(payload);
      if (result.ok) request.resolve(result.value);
      else request.reject(new Error(result.error || 'The guest request failed.'));
    } else if (type === FRAME.EVENT) {
      this.onEvent(this.json(payload));
    } else if (type === FRAME.HELLO) {
      const next = this.json<AgentHello>(payload);
      if (this.hello && this.hello.pid === next.pid) return; // A reply to SYNC, not a restart.
      const restarted = !!this.hello;
      this.hello = next;
      if (restarted) {
        for (const session of this.sessions.values()) session.onExit({ status: 129, error: 'The guest agent restarted.' });
        this.sessions.clear();
        for (const request of this.requests.values()) { clearTimeout(request.timer); request.reject(new Error('The guest agent restarted.')); }
        this.requests.clear();
      }
      for (const waiter of this.helloWaiters.splice(0)) waiter(this.hello);
      this.onHello(this.hello, restarted);
      this.pump();
    }
  }

  // ---- API ----------------------------------------------------------------------
  /** A TCP connection to 127.0.0.1:port inside Linux, made by the agent. */
  connect(port: number): AgentSession {
    const payload = new Uint8Array(2);
    new DataView(payload.buffer).setUint16(0, port, true);
    return this.channel((id) => frame(FRAME.CONNECT, id, payload));
  }
  /** Answer a `ricedos` command: "0 message" or "1 error". */
  reply(id: number, ok: boolean, text: string) {
    this.enqueue(frame(FRAME.REPLY, id, encoder.encode(`${ok ? 0 : 1} ${text}`)));
  }
  open(options: SessionOptions): AgentSession {
    // <cols u16><rows u16> cwd NUL user [NUL argv...], parsed by agent.c and agent.py.
    const text = encoder.encode([options.cwd ?? "", options.user ?? "", ...(options.command ?? [])].join("\0"));
    const payload = new Uint8Array(4 + text.length);
    new DataView(payload.buffer).setUint16(0, options.cols, true);
    new DataView(payload.buffer).setUint16(2, options.rows, true);
    payload.set(text, 4);
    return this.channel((id) => frame(FRAME.OPEN, id, payload));
  }
  private channel(opening: (id: number) => Uint8Array): AgentSession {
    const id = this.nextChannel++;
    const client = this;
    const session: AgentSession = {
      id, pid: 0,
      write(data) { client.enqueue(frame(FRAME.DATA, id, typeof data === 'string' ? encoder.encode(data) : data)); },
      resize(cols, rows) {
        const payload = new Uint8Array(4);
        new DataView(payload.buffer).setUint16(0, cols, true);
        new DataView(payload.buffer).setUint16(2, rows, true);
        client.enqueue(frame(FRAME.RESIZE, id, payload));
      },
      close() { client.enqueue(frame(FRAME.CLOSE, id)); },
      attach() { client.enqueue(frame(FRAME.ATTACH, id)); },
      onData: () => {}, onOpen: () => {}, onExit: () => {},
    };
    this.sessions.set(id, session);
    this.enqueue(opening(id));
    return session;
  }
  request<T>(request: { op: string; [key: string]: unknown }, timeoutMs = 60_000): Promise<T> {
    const id = this.nextChannel++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.requests.delete(id);
        reject(new Error(`The guest did not answer "${request.op}" in time.`));
      }, timeoutMs);
      this.requests.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.enqueue(frame(FRAME.REQUEST, id, encoder.encode(JSON.stringify(request))));
    });
  }
  get sessionCount() { return this.sessions.size; }
}

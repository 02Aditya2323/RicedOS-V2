// Boots the emulated PC: verified assets -> v86 -> Linux -> Debian on the shared
// 9p root -> RicedOS guest agent. One machine per page.
import { AgentClient, type AgentTransport } from "./agent";
import { Journal } from "./journal";
import { RootFS, sha256Hex } from "./fs";
import type { V86Emulator, V86Filesystem } from "./v86-internals";
import guestManifest from "../guest/files.json";

const guestSources = import.meta.glob("../guest/*", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export type Phase = "idle" | "loading" | "booting" | "ready" | "failed";
export interface NetworkConfig { mode: "off" | "fetch" | "wisp"; relayUrl: string; corsProxy: string }
export interface MachineOptions { memoryMB: number; network: NetworkConfig }
interface Asset { url: string; size: number; sha256: string }

export const AGENT_PORT = 1;
const RX_QUEUE = 2 * AGENT_PORT + 2;
const BOOT_TIMEOUT = 180_000;

function agentTransport(emulator: V86Emulator): AgentTransport {
  return {
    send: (bytes) => emulator.bus.send(`virtio-console${AGENT_PORT}-input-bytes`, bytes),
    listen: (receive) => {
      const handler = (bytes: Uint8Array) => receive(new Uint8Array(bytes));
      emulator.add_listener(`virtio-console${AGENT_PORT}-output-bytes`, handler);
      return () => emulator.remove_listener(`virtio-console${AGENT_PORT}-output-bytes`, handler);
    },
    capacity: () => {
      const queue = emulator.v86?.cpu?.devices?.virtio_console?.virtio?.queues?.[RX_QUEUE];
      return queue && queue.is_configured() ? queue.count_requests() : 0;
    },
  };
}

/** Files the desktop writes into the root before every boot (agent, init, sudo…). */
export function guestFiles() {
  return (guestManifest as { path: string; source: string; mode: string; encoding?: string }[]).flatMap((file) => {
    const raw = guestSources[`../guest/${file.source}`];
    if (!raw) return [];
    const bytes = file.encoding === "base64"
      ? Uint8Array.from(atob(raw.replace(/\s+/g, "")), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(raw);
    return bytes.length ? [{ path: file.path, bytes, mode: parseInt(file.mode, 8) }] : [];
  });
}
async function inject(fs: V86Filesystem, files: ReturnType<typeof guestFiles>) {
  for (const file of files) {
    let parent = 0;
    for (const part of file.path.split("/").filter(Boolean).slice(0, -1)) {
      const next = fs.Search(parent, part);
      parent = next >= 0 ? next : fs.CreateDirectory(part, parent);
    }
    const name = file.path.slice(file.path.lastIndexOf("/") + 1);
    let id = fs.Search(parent, name);
    if (id < 0) id = await fs.CreateBinaryFile(name, parent, file.bytes);
    else { await fs.ChangeSize(id, file.bytes.length); await fs.Write(id, 0, file.bytes.length, file.bytes); }
    const inode = fs.GetInode(id);
    inode.mode = 0o100000 | file.mode;
    inode.uid = 0;
    inode.gid = 0;
  }
}

/**
 * v86 resumes a halted CPU (for example, after answering a 9p request) through a
 * postMessage round trip to a helper worker. Python startup alone makes thousands
 * of 9p requests, so that latency dominated boot. Inside our own worker a
 * same-thread MessageChannel is ~10x faster. Pinned to v86 0.5.476 method names.
 */
function fastYield(emulator: V86Emulator) {
  const core = (emulator as unknown as { v86?: { yield?: unknown; yield_callback(tick: number): void; unregister_yield?: () => void } }).v86;
  if (!core || typeof core.yield !== "function" || typeof MessageChannel === "undefined") return;
  core.unregister_yield?.();
  const channel = new MessageChannel();
  let pending: number[] = [];
  channel.port1.onmessage = () => {
    const ticks = pending;
    pending = [];
    for (const tick of ticks) core.yield_callback(tick);
  };
  core.yield = (t: number, tick: number) => {
    if (t < 1) {
      pending.push(tick);
      if (pending.length === 1) channel.port2.postMessage(0);
    } else setTimeout(() => core.yield_callback(tick), t);
  };
  core.unregister_yield = () => channel.port1.close();
}

export class Machine extends EventTarget {
  phase: Phase = "idle";
  status = "Starting Linux…";
  error = "";
  emulator: V86Emulator | null = null;
  root: RootFS | null = null;
  agent: AgentClient | null = null;
  readonly journal = new Journal();
  bootedAt = 0;
  timings: Record<string, number> = {};
  bootAssetBytes = 0;
  memoryMB = 0;
  /** Lines printed on the serial console during boot (kernel log, init). */
  bootLog: string[] = [];
  private serialLine = "";
  private serialListeners = new Set<(bytes: Uint8Array) => void>();
  private started = performance.now();
  // Activity counters for the monitor and top bar.
  private instructions = { last: 0, at: 0, peak: 1 };
  cpuBusyMs = 0;
  diskBusyMs = 0;
  diskLatencyMs: number | null = null;
  private diskOpen = 0;
  private diskSince = 0;
  ninePReads = 0;
  ninePWrites = 0;

  setStatus(status: string, phase: Phase = this.phase) {
    this.status = status;
    this.phase = phase;
    this.timings[status] = Math.round(performance.now() - this.started);
    this.dispatchEvent(new Event("status"));
  }

  async boot(options: MachineOptions): Promise<void> {
    try { await this.run(options); }
    catch (reason) {
      const error = reason instanceof Error ? reason : new Error(String(reason));
      this.error = error.message;
      this.setStatus(`Linux failed: ${error.message}`, "failed");
      const emulator = this.emulator;
      this.emulator = null;
      if (emulator) await emulator.destroy().catch(() => undefined);
      throw error;
    }
  }

  private async run(options: MachineOptions) {
    this.memoryMB = options.memoryMB;
    this.setStatus("Validating boot assets…", "loading");
    if (typeof WebAssembly === "undefined") throw new Error("This browser does not support WebAssembly.");
    const manifestResponse = await fetch("/boot-manifest.json", { signal: AbortSignal.timeout(30_000) });
    if (!manifestResponse.ok) throw new Error("Missing boot manifest. Run npm run assets:prepare.");
    const manifest = (await manifestResponse.json()) as { assets: Record<string, Asset> };
    const names = ["kernel", "bios", "vgaBios", "wasm", "initrd"] as const;
    // HTTP 200 can still be an HTML page; verify bytes before v86 parses them.
    const [kernel, bios, vgaBios, wasm, initrd] = await Promise.all(names.map(async (name) => {
      const asset = manifest.assets[name];
      if (!asset) throw new Error(`The boot manifest is missing ${name}.`);
      const response = await fetch(asset.url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`${asset.url}: HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength !== asset.size || (await sha256Hex(new Uint8Array(buffer))) !== asset.sha256)
        throw new Error(`Invalid ${name} asset (${asset.url}). Run npm run assets:prepare.`);
      this.bootAssetBytes += buffer.byteLength;
      return buffer;
    }));
    const header = new DataView(kernel);
    if (kernel.byteLength < 0x208 || header.getUint16(0x1fe, true) !== 0xaa55 || header.getUint32(0x202, true) !== 0x53726448)
      throw new Error("Invalid Linux bzImage boot header.");
    const metadataResponse = await fetch("/debian-9p/fs.json", { signal: AbortSignal.timeout(60_000) });
    if (!metadataResponse.ok) throw new Error("The Debian root filesystem is missing. Run npm run rootfs:prepare.");
    const metadataText = await metadataResponse.text();
    let metadata: { version: number; fsroot: unknown[] };
    try { metadata = JSON.parse(metadataText); } catch { throw new Error("Debian fs.json is not JSON (check for an HTML fallback response)."); }
    if (metadata.version !== 3 || !Array.isArray(metadata.fsroot)) throw new Error("Unsupported Debian filesystem manifest.");
    const metadataBytes = new TextEncoder().encode(metadataText);
    this.bootAssetBytes += metadataBytes.length;
    const baseHash = await sha256Hex(metadataBytes);

    this.setStatus("Loading the v86 x86 emulator…");
    const [{ V86 }, module] = await Promise.all([import("v86"), WebAssembly.compile(wasm)]);
    const metadataUrl = URL.createObjectURL(new Blob([metadataText], { type: "application/json" }));
    const net = options.network;
    const netDevice = net.mode === "off" ? undefined : {
      type: "virtio",
      relay_url: net.mode === "fetch" ? "fetch" : net.relayUrl,
      ...(net.corsProxy ? { cors_proxy: net.corsProxy } : {}),
    };
    let finish!: (error?: Error) => void;
    const loaded = new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => finish(new Error("The emulator did not load in time.")), 120_000);
      finish = (error) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(); };
    });
    try {
      const emulator = (this.emulator = new V86({
        wasm_fn: async (imports: WebAssembly.Imports) => (await WebAssembly.instantiate(module, imports)).exports,
        memory_size: options.memoryMB * 1024 * 1024,
        vga_memory_size: 2 * 1024 * 1024,
        bios: { buffer: bios }, vga_bios: { buffer: vgaBios },
        bzimage: { buffer: kernel }, initrd: { buffer: initrd },
        filesystem: { basefs: metadataUrl, baseurl: "/debian-9p/base/" },
        cmdline: `console=ttyS0,115200 tsc=reliable mitigations=off random.trust_cpu=on panic=0 i8042.noaux i8042.nokbd 8250.nr_uarts=1 loglevel=6${netDevice ? " rise.net=1" : ""}`,
        virtio_console: true,
        ...(netDevice ? { net_device: netDevice } : {}),
        disable_speaker: true, disable_keyboard: true, disable_mouse: true, autostart: false,
      } as never) as unknown as V86Emulator);
      emulator.add_listener("serial0-output-byte", (byte: number) => this.serial(byte));
      emulator.add_listener("download-error", (event: { file_name: string }) => finish(new Error(`v86 could not load ${event.file_name}`)));
      emulator.add_listener("emulator-loaded", () => finish());
      emulator.add_listener("9p-read-start", () => this.diskStart());
      emulator.add_listener("9p-read-end", () => this.diskEnd());
      emulator.add_listener("9p-write-end", () => { this.ninePWrites++; });
      await loaded;
    } finally { URL.revokeObjectURL(metadataUrl); }

    const emulator = this.emulator!;
    fastYield(emulator); // Before run(): no tick is in flight yet.
    const fs = emulator.fs9p;
    this.setStatus("Restoring your workspace from this browser…");
    const restored = await this.journal.restore(fs, baseHash).catch((error) => {
      console.warn("Workspace restore failed; starting from the base image.", error);
      this.journal.status.error = `Restore failed: ${error instanceof Error ? error.message : error}`;
      return "fresh" as const;
    });
    this.timings.restored = restored === "restored" ? 1 : 0;
    await inject(fs, guestFiles());
    this.root = new RootFS(fs);
    this.root.observe((kind, ids) => {
      this.journal.changed(kind, ids);
      this.dispatchEvent(new CustomEvent("fschange", { detail: { kind, ids } }));
    });
    this.journal.start();
    this.wrapStorageReads(fs);

    this.setStatus("Booting the Linux kernel…", "booting");
    const agent = (this.agent = new AgentClient(agentTransport(emulator)));
    agent.onHello = (_hello, restarted) => {
      if (restarted) this.dispatchEvent(new Event("agent-restart"));
    };
    await emulator.run();
    // Booting keeps the emulated CPU saturated: its instruction rate is the 100 % reference.
    this.instructions = { last: emulator.get_instruction_counter(), at: performance.now(), peak: 1 };
    const calibrate = setInterval(() => {
      const now = performance.now(), count = emulator.get_instruction_counter();
      const rate = ((count - this.instructions.last + 2 ** 32) % 2 ** 32) / Math.max(1, now - this.instructions.at);
      this.instructions = { last: count, at: now, peak: Math.max(this.instructions.peak, rate) };
    }, 500);
    const ready = agent.ready(BOOT_TIMEOUT);
    ready.finally(() => clearInterval(calibrate)).catch(() => undefined);
    const panic = new Promise<never>((_, reject) => {
      const check = () => {
        const tail = this.bootLog.slice(-20).join("\n") + this.serialLine;
        if (/RISE_BOOT_ERROR:|Kernel panic - not syncing/.test(tail)) reject(new Error(`Guest boot failed: ${tail.slice(-600).trim()}`));
      };
      this.addEventListener("bootlog", check);
      ready.finally(() => this.removeEventListener("bootlog", check)).catch(() => undefined);
    });
    await Promise.race([ready, panic]);
    this.bootedAt = Date.now();
    this.timings.timeToAgentMs = Math.round(performance.now() - this.started);
    this.instructions = { ...this.instructions, last: emulator.get_instruction_counter(), at: performance.now() };
    this.setStatus("Linux running", "ready");
  }

  // ---- Serial console (boot log + root rescue shell) ----------------------
  private serial(byte: number) {
    const char = String.fromCharCode(byte);
    if (char === "\n") {
      const line = this.serialLine.replace(/\r$/, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
      this.serialLine = "";
      this.bootLog.push(line);
      if (line.startsWith("RicedOS: starting the desktop agent")) this.timings.initDoneMs = Math.round(performance.now() - this.started);
      if (this.bootLog.length > 2000) this.bootLog.splice(0, 500);
      this.dispatchEvent(new CustomEvent("bootlog", { detail: line }));
    } else if (this.serialLine.length < 4096) this.serialLine += char;
    if (this.serialListeners.size) {
      const bytes = new Uint8Array([byte]);
      for (const listener of this.serialListeners) listener(bytes);
    }
  }
  onSerial(listener: (bytes: Uint8Array) => void) {
    this.serialListeners.add(listener);
    return () => this.serialListeners.delete(listener);
  }
  sendSerial(data: string) { this.emulator?.serial0_send(data); }

  // ---- Activity -------------------------------------------------------------
  private diskStart() {
    this.ninePReads++;
    if (!this.diskOpen++) this.diskSince = performance.now();
  }
  private diskEnd() {
    if (this.diskOpen && !--this.diskOpen) this.diskBusyMs += performance.now() - this.diskSince;
  }
  /**
   * Base files arrive over HTTP on first use. v86 forgets a file's bytes when the
   * guest closes it, so every new process would download libc, bash or python3
   * again. Bodies are content-addressed, so a bounded LRU can never be stale.
   */
  fetches = { count: 0, bytes: 0, totalMs: 0, beforeReady: 0, cacheHits: 0, unique: 0 };
  private bodies = new Map<string, Uint8Array>();
  private bodyBytes = 0;
  private static BODY_CACHE_LIMIT = 160 * 1024 * 1024;
  private wrapStorageReads(fs: V86Filesystem) {
    type Storage = { load_from_server?: (sha: string, size: number) => Promise<Uint8Array>; cache(sha: string, data: Uint8Array): Promise<void> };
    const storage = (fs as unknown as { storage?: Storage }).storage;
    if (!storage?.load_from_server) return;
    const load = storage.load_from_server.bind(storage);
    const inflight = new Map<string, Promise<Uint8Array>>();
    storage.load_from_server = async (sha: string, size: number) => {
      const cached = this.bodies.get(sha);
      if (cached) {
        this.bodies.delete(sha);
        this.bodies.set(sha, cached);
        this.fetches.cacheHits++;
        // v86 may write into the buffer it is given, so hand out a private copy.
        const copy = cached.slice();
        await storage.cache(sha, copy);
        return copy;
      }
      const pending = inflight.get(sha);
      if (pending) { const bytes = (await pending).slice(); await storage.cache(sha, bytes); return bytes; }
      const started = performance.now();
      const request = load(sha, size);
      inflight.set(sha, request);
      try {
        const bytes = await request;
        const ms = performance.now() - started;
        this.diskLatencyMs = ms;
        this.fetches.count++;
        this.fetches.unique++;
        this.fetches.bytes += bytes.length;
        this.fetches.totalMs += ms;
        if (this.phase !== "ready") this.fetches.beforeReady++;
        this.remember(sha, bytes.slice());
        return bytes;
      } finally { inflight.delete(sha); }
    };
  }
  private remember(sha: string, bytes: Uint8Array) {
    if (bytes.length > Machine.BODY_CACHE_LIMIT / 4) return;
    this.bodies.set(sha, bytes);
    this.bodyBytes += bytes.length;
    for (const [key, value] of this.bodies) {
      if (this.bodyBytes <= Machine.BODY_CACHE_LIMIT) break;
      this.bodies.delete(key);
      this.bodyBytes -= value.length;
    }
  }
  /** Busy time derived from emulated instructions per second relative to the peak seen. */
  sampleCpu() {
    const emulator = this.emulator;
    if (!emulator || this.phase !== "ready") return this.cpuBusyMs;
    const now = performance.now();
    const count = emulator.get_instruction_counter();
    const delta = (count - this.instructions.last + 2 ** 32) % 2 ** 32;
    const span = now - this.instructions.at;
    if (span > 0) {
      const rate = delta / span;
      this.instructions.peak = Math.max(rate, this.instructions.peak * 0.9995);
      this.cpuBusyMs += Math.min(1, rate / this.instructions.peak) * span;
    }
    this.instructions.last = count;
    this.instructions.at = now;
    return this.cpuBusyMs;
  }
  diskBusyNow() {
    return this.diskBusyMs + (this.diskOpen ? performance.now() - this.diskSince : 0);
  }
}

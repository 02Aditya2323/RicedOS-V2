// The desktop's single entry point to Linux. Every app (Files, Code, Terminal,
// Monitor, Settings) uses this API; it is the same API the CheerpX-era RicedOS had.
//
// Behind it, a dedicated worker owns the emulated PC (src/runtime/worker.ts):
//   files      -> direct calls on the shared 9p tree, no guest round trip
//   terminals  -> real PTYs from the guest agent over virtio-console
//   processes, Git, system info, live /proc /sys /dev /tmp -> guest agent requests
import type { IDisposable, Terminal } from "@xterm/xterm";
import type { FileEntry } from "./runtime/fs";
import type { JournalStatus } from "./runtime/journal";
import type { NetStatus } from "./runtime/net";
import type {
  Activity, Diagnostics, FromWorker, GitStatus, GuestPort, GuestProcess, GuestRequest, GuestResponse, SystemInfo, TextFile, ToWorker,
} from "./runtime/protocol";
export type { GuestEvent, GuestPort } from "./runtime/protocol";
import { requestPersistentStorage } from "./workspace/storage";
import { readNetworkSettings } from "./workspace/network";
import { safeLocalStorageGet } from "./idbMedia";

export type { FileEntry } from "./runtime/fs";
export type { GitChange, GitStatus, GuestProcess, SystemInfo, TextFile } from "./runtime/protocol";
export interface GuestActivity {
  cpu: "ready" | "busy";
  disk: "ready" | "busy";
  diskLatencyMs: number | null;
  processesCreated: number;
  /** Total milliseconds the emulated CPU / root filesystem were busy since boot. */
  cpuBusyMs: number;
  diskBusyMs: number;
}
export type GuestNetwork = NetStatus;
export type ShellState = "starting" | "running" | "exited" | "failed";

export const MEMORY_KEY = "ricedos_memory_mb";
export const memorySetting = () => {
  const saved = Number(safeLocalStorageGet(MEMORY_KEY));
  return [256, 384, 512, 768, 1024].includes(saved) ? saved : 512;
};

interface Session {
  key: number;
  terminal: Terminal;
  input: IDisposable[];
  state: (state: ShellState) => void;
  closed: boolean;
}

const INITIAL: Diagnostics = {
  phase: "idle", status: "Starting Linux…", error: "", timings: {}, bootAssetBytes: 0, memoryMB: 0, bootedAt: 0,
  journal: { restored: false, restoredAt: 0, lastSavedAt: 0, pending: false, savedBytes: 0, files: 0, error: "", name: "" },
  agentBytesIn: 0, agentBytesOut: 0, sessions: 0, dirtyBytes: 0, ninePReads: 0,
  fetches: { count: 0, bytes: 0, totalMs: 0, beforeReady: 0, cacheHits: 0, unique: 0 },
  network: { mode: "off", state: "off", relay: "", address: "", error: "", bytesIn: 0, bytesOut: 0, connections: 0, dnsQueries: 0 },
};

export class LinuxRuntime extends EventTarget {
  static getInstance() {
    const registry = globalThis as typeof globalThis & { __ricedosRuntime?: LinuxRuntime };
    return (registry.__ricedosRuntime ??= new LinuxRuntime());
  }
  private worker: Worker | null = null;
  private initialization?: Promise<void>;
  private calls = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private nextId = 1;
  private state: Diagnostics = INITIAL;
  private bootLog: string[] = [];
  private activity: Activity = { cpuBusyMs: 0, diskBusyMs: 0, diskLatencyMs: null, diskBusy: false };
  private sessions = new Map<string, Session>();
  private byKey = new Map<number, Session>();
  private nextKey = 1;
  private active: string | null = null;
  private directoryCache = new Map<string, FileEntry[]>();
  private serialListeners = new Set<(bytes: Uint8Array) => void>();
  private ports: GuestPort[] = [];

  constructor() {
    super();
    if (typeof window !== "undefined") {
      // Write any pending Linux changes before the tab goes away.
      addEventListener("pagehide", () => void this.flushJournal().catch(() => undefined));
      document.addEventListener("visibilitychange", () => { if (document.hidden) void this.flushJournal().catch(() => undefined); });
    }
  }

  // ---- Worker plumbing --------------------------------------------------------------
  private send(message: ToWorker, transfer: Transferable[] = []) { this.worker?.postMessage(message, transfer); }
  private call<T>(method: string, ...args: unknown[]): Promise<T> {
    if (!this.worker) return Promise.reject(new Error("Linux has not been started."));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.calls.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.send({ type: "call", id, method, args });
    });
  }
  private async booted<T>(method: string, ...args: unknown[]): Promise<T> {
    await this.initBase();
    return this.call<T>(method, ...args);
  }
  private receive(message: FromWorker) {
    switch (message.type) {
      case "result": {
        const call = this.calls.get(message.id);
        if (!call) return;
        this.calls.delete(message.id);
        if (message.ok) call.resolve(message.value);
        else call.reject(new Error(message.error));
        return;
      }
      case "state": {
        const before = this.state;
        this.state = message.diagnostics;
        if (before.status !== this.state.status || before.phase !== this.state.phase) this.dispatchEvent(new Event("status"));
        if (JSON.stringify(before.journal) !== JSON.stringify(this.state.journal)) this.dispatchEvent(new Event("journal"));
        if (JSON.stringify(before.network) !== JSON.stringify(this.state.network)) this.dispatchEvent(new Event("network"));
        return;
      }
      case "guest-event":
        if (message.event.type === "ports") this.ports = message.event.ports;
        this.dispatchEvent(new CustomEvent("guest-event", { detail: message.event }));
        return;
      case "bootlog":
        this.bootLog.push(...message.lines);
        if (this.bootLog.length > 2000) this.bootLog.splice(0, this.bootLog.length - 1500);
        for (const line of message.lines) this.dispatchEvent(new CustomEvent("bootlog", { detail: line }));
        return;
      case "files":
        this.directoryCache.clear();
        this.dispatchEvent(new CustomEvent("files", { detail: { kind: message.kind, paths: message.paths } }));
        return;
      case "activity": this.activity = message.activity; return;
      case "agent-restart": this.dispatchEvent(new Event("agent-restart")); return;
      case "serial": for (const listener of this.serialListeners) listener(message.data); return;
      case "tty-open": {
        const session = this.byKey.get(message.key);
        if (session && !session.closed) session.state("running");
        return;
      }
      case "tty-data": {
        const session = this.byKey.get(message.key);
        if (session && !session.closed) session.terminal.write(message.data);
        return;
      }
      case "tty-exit": {
        const session = this.byKey.get(message.key);
        this.byKey.delete(message.key);
        if (!session || session.closed) return;
        session.input.forEach((d) => d.dispose());
        session.input = [];
        const { info } = message;
        if (info.error) { session.terminal.writeln(`\r\n\x1b[31m[${info.error}]\x1b[0m`); session.state("failed"); }
        else { session.terminal.writeln(`\r\n\x1b[90m[Process exited with code ${info.status}]\x1b[0m`); session.state("exited"); }
        return;
      }
    }
  }

  // ---- Lifecycle -------------------------------------------------------------------------
  get bootedAt() { return this.state.bootedAt; }
  isReady() { return this.state.phase === "ready"; }
  getStatus() { return this.state.status; }
  getPhase() { return this.state.phase; }
  getBootLog() { return this.bootLog; }
  getHelperState() { return this.state.phase === "ready" ? "ready" : this.state.phase === "failed" ? "failed" : "starting"; }
  getTerminalMode(_id: string) { return "full" as const; }
  getActivePaneId() { return this.active; }
  getPaneCount() { return this.sessions.size; }
  getJournal(): JournalStatus & { name: string } { return this.state.journal; }
  getDiagnostics() { return { ...this.state, bootLogTail: this.bootLog.slice(-40) }; }

  initBase(): Promise<void> {
    return (this.initialization ??= this.initialize());
  }
  private setFailure(message: string) {
    this.state = { ...this.state, phase: "failed", status: `Linux failed: ${message}`, error: message };
    this.dispatchEvent(new Event("status"));
    return new Error(message);
  }
  private async initialize() {
    const missing = [
      typeof WebAssembly === "undefined" && "WebAssembly",
      typeof Worker === "undefined" && "Web Workers",
      typeof indexedDB === "undefined" && "IndexedDB",
      !navigator.locks && "Web Locks",
    ].filter(Boolean);
    if (missing.length)
      throw this.setFailure(`This browser is missing ${missing.join(", ")}. Use a current Chrome, Edge, Firefox (121+) or Safari (16.4+).`);
    await new Promise<void>((resolve, reject) => {
      void navigator.locks.request("ricedos-rootfs-owner", { ifAvailable: true }, async (lock) => {
        if (!lock) { reject(this.setFailure("RicedOS is already open in another tab. Close that tab and reload.")); return; }
        resolve();
        await new Promise<void>(() => {}); // Held for the life of the page.
      }).catch(reject);
    });
    void requestPersistentStorage();
    this.worker = new Worker(new URL("./runtime/worker.ts", import.meta.url), { type: "module", name: "ricedos-machine" });
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => this.receive(event.data);
    this.worker.onerror = (event) => { this.setFailure(`The machine worker crashed: ${event.message || "unknown error"}`); };
    try {
      await this.call("boot", { memoryMB: memorySetting(), network: readNetworkSettings() });
    } catch (error) {
      throw this.setFailure(error instanceof Error ? error.message : String(error));
    }
  }
  /** Factory reset: forget every change to the Linux root saved in this browser. */
  async resetSystem() {
    await this.call("resetSystem").catch(() => undefined);
    location.reload();
  }
  flushJournal() { return this.worker ? this.call<void>("flushJournal") : Promise.resolve(); }
  staleJournals() { return this.call<string[]>("staleJournals"); }
  deleteJournal(name: string) { return this.call<void>("deleteJournal", name); }
  /** All Linux changes (files, settings, installed packages) as one .ricedos file. */
  exportMachine() { return this.booted<Blob>("exportMachine"); }
  /** Replace the saved changes with a machine file; reload afterwards. */
  importMachine(file: Blob) { return this.booted<{ files: number; bytes: number; exportedAt: number }>("importMachine", file); }

  // ---- Activity and network ----------------------------------------------------------------
  getActivity(): GuestActivity {
    return {
      cpu: "ready", disk: this.activity.diskBusy ? "busy" : "ready", diskLatencyMs: this.activity.diskLatencyMs,
      processesCreated: 0, cpuBusyMs: this.activity.cpuBusyMs, diskBusyMs: this.activity.diskBusyMs,
    };
  }
  getNetwork(): GuestNetwork { return { ...this.state.network }; }
  /** TCP ports something in Linux listens on (pushed by the agent). */
  getPorts(): GuestPort[] { return [...this.ports]; }
  /** HTTP request to a web server running in Linux (used by the Preview window). */
  guestHttp(port: number, request: GuestRequest) { return this.booted<GuestResponse>("httpRequest", port, request); }
  /** Reply to a `ricedos …` command typed in Linux. */
  replyGuest(id: number, ok: boolean, text: string) { return this.call<void>("replyGuest", id, ok, text); }
  systemInfo() { return this.booted<SystemInfo>("systemInfo"); }
  exec(argv: string[], options: { cwd?: string; input?: string; timeout?: number; user?: string } = {}) {
    return this.booted<{ status: number; stdout: string; stderr: string }>("exec", argv, options);
  }

  // ---- Files ------------------------------------------------------------------------------------
  peekDirectory(path: string) { return this.directoryCache.get(path); }
  async listDirectory(path: string, _force = false): Promise<FileEntry[]> {
    const entries = await this.booted<FileEntry[]>("listDirectory", path);
    if (this.directoryCache.size >= 200) this.directoryCache.delete(this.directoryCache.keys().next().value!);
    this.directoryCache.set(path, entries);
    return entries;
  }
  readFile(path: string) { return this.booted<TextFile>("readFile", path); }
  readOrCreateFile(path: string) { return this.booted<TextFile>("readOrCreateFile", path); }
  writeFile(path: string, text: string, revision: string) { return this.booted<{ revision: string }>("writeFile", path, text, revision); }
  createFile(path: string) { return this.booted<void>("createFile", path); }
  createDirectory(path: string) { return this.booted<void>("createDirectory", path); }
  rename(path: string, destination: string) { return this.booted<void>("rename", path, destination); }
  copy(path: string, destination: string) { return this.booted<void>("copy", path, destination); }
  remove(path: string) { return this.booted<void>("remove", path); }
  async upload(path: string, file: File) {
    return this.booted<void>("upload", path, new Uint8Array(await file.arrayBuffer()));
  }
  async download(path: string) {
    return new Blob([(await this.booted<Uint8Array>("download", path)) as Uint8Array<ArrayBuffer>]);
  }
  /** Create or overwrite a file with these bytes. */
  saveBytes(path: string, bytes: Uint8Array) { return this.booted<void>("saveBytes", path, bytes); }
  archiveDirectory(path: string) { return this.booted<Blob>("archiveDirectory", path); }
  restoreArchive(blob: Blob, label: string) { return this.booted<string>("restoreArchive", blob, label); }

  // ---- Git and processes ---------------------------------------------------------------------------
  gitStatus(path: string) { return this.booted<GitStatus>("gitStatus", path); }
  gitInit(path: string) { return this.booted("gitInit", path); }
  gitDiff(path: string, file: string, staged = false) { return this.booted<string>("gitDiff", path, file, staged); }
  gitStage(path: string, file: string) { return this.booted("gitStage", path, file); }
  gitUnstage(path: string, file: string) { return this.booted("gitUnstage", path, file); }
  gitCommit(path: string, message: string) { return this.booted("gitCommit", path, message); }
  gitIdentity(path: string, authorName: string, authorEmail: string) { return this.booted("gitIdentity", path, authorName, authorEmail); }
  processes() { return this.booted<GuestProcess[]>("processes"); }
  signalProcess(process: GuestProcess, action: "terminate" | "kill" | "pause" | "resume") {
    return this.booted("signalProcess", process.pid, process.started, action);
  }

  // ---- Terminals -------------------------------------------------------------------------------------
  async spawnTerminal(id: string, terminal: Terminal, state: (s: ShellState) => void, cwd = "/home/user", options: { user?: string; command?: string[] } = {}) {
    this.closeTerminal(id);
    const key = this.nextKey++;
    const session: Session = { key, terminal, input: [], state, closed: false };
    this.sessions.set(id, session);
    this.byKey.set(key, session);
    this.active = id;
    state("starting");
    try { await this.initBase(); }
    catch (error) {
      if (!session.closed) { terminal.writeln(`\r\n\x1b[31m${error instanceof Error ? error.message : String(error)}\x1b[0m`); state("failed"); }
      return;
    }
    if (session.closed) return;
    const encoder = new TextEncoder();
    const write = (data: Uint8Array) => { if (!session.closed) this.send({ type: "tty-input", key, data }, [data.buffer]); };
    session.input = [
      terminal.onData((data) => { this.active = id; write(encoder.encode(data)); }),
      terminal.onBinary((data) => write(Uint8Array.from(data, (c) => c.charCodeAt(0) & 255))),
    ];
    this.send({ type: "tty-open", key, options: { cols: terminal.cols, rows: terminal.rows, cwd, user: options.user, command: options.command } });
  }
  focusTerminal(id: string) {
    const session = this.sessions.get(id);
    if (!session || session.closed) return;
    this.active = id;
    session.terminal.focus();
  }
  resizeTerminal(id: string, cols: number, rows: number) {
    const session = this.sessions.get(id);
    if (session && !session.closed) this.send({ type: "tty-resize", key: session.key, cols, rows });
  }
  closeTerminal(id: string) {
    const session = this.sessions.get(id);
    if (!session) return;
    session.closed = true;
    session.input.forEach((d) => d.dispose());
    this.send({ type: "tty-close", key: session.key });
    this.sessions.delete(id);
    this.byKey.delete(session.key);
    if (this.active === id) this.active = null;
  }

  // ---- Serial rescue console -----------------------------------------------------------------------------
  onSerial(listener: (bytes: Uint8Array) => void) {
    this.serialListeners.add(listener);
    if (this.serialListeners.size === 1) this.send({ type: "serial-watch", on: true });
    return () => {
      this.serialListeners.delete(listener);
      if (!this.serialListeners.size) this.send({ type: "serial-watch", on: false });
    };
  }
  sendSerial(data: string) { this.send({ type: "serial-input", data }); }
}

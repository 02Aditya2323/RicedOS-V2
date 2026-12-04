// Runs inside the machine worker: owns v86, the shared 9p root and the guest agent,
// and implements every desktop operation with direct calls on that tree.
import { Machine } from "./machine";
import { FsError, isLivePath, parentPath, sha256Hex, TRANSFER_LIMIT, type FileEntry } from "./fs";
import { archiveFolder, restoreArchive } from "./tar";
import { deleteDatabase, staleJournals } from "./journal";
import type { BootOptions, Diagnostics, GitStatus, GuestProcess, SystemInfo, TextFile } from "./protocol";
import { encodeRequest, ResponseParser, type GuestRequest, type GuestResponse } from "./http";

const USER = { name: "user", home: "/home/user", uid: 1000, gid: 1000 };
const HOME_NOTES = "/home/user/ricedos-notes.txt";

export interface HostEvents {
  files(kind: "structure" | "content", paths: string[]): void;
}

export class MachineHost {
  readonly machine = new Machine();
  private booting?: Promise<void>;
  private local = 0;
  private pendingStructure = new Set<number>();
  private pendingContent = new Set<number>();
  private changeTimer: ReturnType<typeof setTimeout> | null = null;
  private lastChangeEvent = 0;
  private events: HostEvents;

  constructor(events: HostEvents) {
    this.events = events;
    this.machine.addEventListener("fschange", (event) => this.guestChanged((event as CustomEvent).detail));
  }

  boot(options: BootOptions) {
    return (this.booting ??= this.machine.boot(options));
  }
  private async ready() {
    if (!this.booting) throw new FsError("Linux has not been started.");
    await this.booting;
    return { root: this.machine.root!, agent: this.machine.agent! };
  }
  // ---- Web servers inside Linux (previews) --------------------------------------------
  /** One HTTP request to 127.0.0.1:<port> in the guest, over an agent TCP channel. */
  async httpRequest(port: number, request: GuestRequest): Promise<GuestResponse> {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid port.");
    const { agent } = await this.ready();
    if (agent.hello && agent.hello.native === false) throw new Error("Previews need the native guest agent.");
    return new Promise((resolve, reject) => {
      const session = agent.connect(port);
      const parser = new ResponseParser(request.method);
      let settled = false;
      const finish = (error: Error | null, response?: GuestResponse) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        session.close();
        if (error) reject(error);
        else resolve(response!);
      };
      const timer = setTimeout(() => finish(new Error(`Port ${port} did not answer within 60 seconds.`)), 60_000);
      session.onOpen = () => session.write(encodeRequest(port, request));
      session.onData = (bytes) => {
        try {
          parser.push(bytes);
          if (parser.complete) finish(null, parser.result());
        } catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
      };
      session.onExit = (info) => {
        if (info.error) finish(new Error(info.error));
        else try { finish(null, parser.result()); } catch (error) { finish(error as Error); }
      };
    });
  }
  ports() { return this.machine.ports; }
  /** Answer a `ricedos` command typed in Linux. */
  async replyGuest(id: number, ok: boolean, text: string) {
    const { agent } = await this.ready();
    agent.reply(id, ok, text);
  }

  private async request<T>(request: { op: string; [key: string]: unknown }, timeout?: number) {
    const { agent } = await this.ready();
    return agent.request<T>(request, timeout);
  }
  diagnostics(): Diagnostics {
    const m = this.machine;
    return {
      phase: m.phase, status: m.status, error: m.error, timings: m.timings, bootAssetBytes: m.bootAssetBytes,
      memoryMB: m.memoryMB, bootedAt: m.bootedAt, journal: { ...m.journal.status, name: m.journal.name },
      agentBytesIn: m.agent?.bytesIn ?? 0, agentBytesOut: m.agent?.bytesOut ?? 0, sessions: m.agent?.sessionCount ?? 0,
      dirtyBytes: m.root?.dirtyBytes() ?? 0, ninePReads: m.ninePReads, fetches: { ...m.fetches },
      network: m.networkStatus,
    };
  }

  // ---- Change feed ---------------------------------------------------------------
  private async localChange<T>(kind: "structure" | "content", paths: string[], job: () => Promise<T> | T): Promise<T> {
    this.local++;
    try { return await job(); }
    finally {
      this.local--;
      this.events.files(kind, paths);
    }
  }
  /** Linux changed the tree (a shell, a compiler, apt…): report it, throttled to ~1/s. */
  private guestChanged({ kind, ids }: { kind: "structure" | "content"; ids: number[] }) {
    if (this.local) return;
    for (const id of ids) (kind === "structure" ? this.pendingStructure : this.pendingContent).add(id);
    if (this.changeTimer) return;
    const wait = Math.max(250, 1000 - (Date.now() - this.lastChangeEvent));
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      this.lastChangeEvent = Date.now();
      const root = this.machine.root;
      if (!root) return;
      const structure = [...this.pendingStructure].slice(0, 200).map((id) => root.pathOf(id)).filter((p): p is string => !!p);
      const content = [...this.pendingContent].slice(0, 200).map((id) => root.pathOf(id)).filter((p): p is string => !!p);
      this.pendingStructure.clear();
      this.pendingContent.clear();
      if (structure.length) this.events.files("structure", structure);
      if (content.length) this.events.files("content", content);
    }, wait);
  }

  // ---- Files ---------------------------------------------------------------------
  async listDirectory(path: string): Promise<FileEntry[]> {
    const { root } = await this.ready();
    return isLivePath(path) ? this.request<FileEntry[]>({ op: "live-list", path }) : root.list(path);
  }
  async readFile(path: string): Promise<TextFile> {
    const { root } = await this.ready();
    if (isLivePath(path)) {
      const { text } = await this.request<{ text: string }>({ op: "live-read", path });
      return { text, revision: await sha256Hex(new TextEncoder().encode(text)), readOnly: true };
    }
    return root.readText(path);
  }
  async readOrCreateFile(path: string): Promise<TextFile> {
    const { root } = await this.ready();
    const target = isLivePath(path) ? HOME_NOTES : path;
    if (!root.exists(target)) await this.localChange("structure", [target], () => root.write(target, new Uint8Array(0), { exclusive: true }));
    return { ...(await root.readText(target)), path: target };
  }
  async writeFile(path: string, text: string, revision: string) {
    const { root } = await this.ready();
    if (isLivePath(path)) throw new FsError("Live kernel files are read-only here. Use a terminal with sudo.");
    return this.localChange("content", [path], () => root.writeText(path, text, revision));
  }
  async createFile(path: string) {
    const { root } = await this.ready();
    await this.localChange("structure", [path], () => root.write(path, new Uint8Array(0), { exclusive: true }));
  }
  async createDirectory(path: string) {
    const { root } = await this.ready();
    await this.localChange("structure", [path], () => root.mkdir(path));
  }
  async rename(path: string, destination: string) {
    const { root } = await this.ready();
    await this.localChange("structure", [path, destination], () => root.rename(path, destination));
  }
  async copy(path: string, destination: string) {
    const { root } = await this.ready();
    await this.localChange("structure", [path, destination], () => root.copy(path, destination));
  }
  async remove(path: string) {
    const { root } = await this.ready();
    await this.localChange("structure", [path], () => root.remove(path));
  }
  async upload(path: string, bytes: Uint8Array) {
    if (bytes.length > TRANSFER_LIMIT) throw new FsError("Uploads must be 256 MiB or smaller.");
    const { root } = await this.ready();
    if (root.exists(path)) throw new FsError("A file with this name already exists. Rename it first.");
    await this.localChange("structure", [path], () => root.write(path, bytes, { exclusive: true }));
  }
  /** Create or overwrite a file with binary content (SQLite Studio saves). */
  async saveBytes(path: string, bytes: Uint8Array) {
    if (bytes.length > TRANSFER_LIMIT) throw new FsError("Files must be 256 MiB or smaller.");
    if (isLivePath(path)) throw new FsError("Live kernel files are read-only here.");
    const { root } = await this.ready();
    const created = !root.exists(path);
    await this.localChange(created ? "structure" : "content", [path], () => root.write(path, bytes));
  }
  async download(path: string): Promise<Uint8Array> {
    const { root } = await this.ready();
    if (isLivePath(path)) return new TextEncoder().encode((await this.readFile(path)).text);
    return root.read(path);
  }
  async archiveDirectory(path: string): Promise<Blob> {
    const { root } = await this.ready();
    if (path !== USER.home && !path.startsWith(USER.home + "/")) throw new FsError("Backups are available for folders inside /home/user.");
    return archiveFolder(root, path);
  }
  async restoreArchive(blob: Blob, label: string) {
    const { root } = await this.ready();
    const base = `${USER.home}/Restored`;
    return this.localChange("structure", [base, parentPath(base)], () => restoreArchive(root, blob, base, label, USER));
  }

  // ---- Guest requests -------------------------------------------------------------
  gitStatus(path: string) { return this.request<GitStatus>({ op: "git-status", path }); }
  gitInit(path: string) { return this.request({ op: "git-init", path }).finally(() => this.events.files("structure", [path])); }
  gitDiff(path: string, file: string, staged: boolean) { return this.request<string>({ op: "git-diff", path, file, staged }); }
  gitStage(path: string, file: string) { return this.request({ op: "git-stage", path, file }).finally(() => this.events.files("content", [path])); }
  gitUnstage(path: string, file: string) { return this.request({ op: "git-unstage", path, file }).finally(() => this.events.files("content", [path])); }
  gitCommit(path: string, message: string) { return this.request({ op: "git-commit", path, message }, 90_000).finally(() => this.events.files("content", [path])); }
  gitIdentity(path: string, authorName: string, authorEmail: string) { return this.request({ op: "git-identity", path, authorName, authorEmail }); }
  processes() { return this.request<GuestProcess[]>({ op: "processes" }); }
  signalProcess(pid: number, started: string, action: string) { return this.request({ op: "process-signal", pid, started, action }); }
  systemInfo() { return this.request<SystemInfo>({ op: "sysinfo" }); }
  exec(argv: string[], options: { cwd?: string; input?: string; timeout?: number; user?: string }) {
    return this.request<{ status: number; stdout: string; stderr: string }>({ op: "exec", argv, ...options }, ((options.timeout ?? 30) + 5) * 1000);
  }

  // ---- Persistence ------------------------------------------------------------------
  flushJournal() { return this.machine.journal.flush(); }
  staleJournals() { return staleJournals(this.machine.journal.name); }
  deleteJournal(name: string) { return deleteDatabase(name); }
  exportMachine() { return this.machine.journal.exportMachine(); }
  async importMachine(file: Blob) {
    const result = await this.machine.journal.importMachine(file);
    await this.machine.emulator?.stop().catch(() => undefined);
    return result;
  }
  async resetSystem() {
    const name = this.machine.journal.name;
    this.machine.journal.disable();
    await this.machine.emulator?.stop().catch(() => undefined);
    for (const db of [name, ...(await staleJournals(name).catch(() => []))]) if (db) await deleteDatabase(db);
  }
  validDirectory(path: string) {
    const root = this.machine.root;
    return !!root && !isLivePath(path) && root.isDirectory(path) ? path : USER.home;
  }
}

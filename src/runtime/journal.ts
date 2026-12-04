// Persistence for the shared 9p root, entirely in IndexedDB.
//
// The base Debian tree never changes and stays on the server (hash-named files,
// fetched on demand). What changes is small: the inode table and the bodies of
// files the guest or the desktop created or modified (v86 keeps those in
// fs.inodedata with status STATUS_OK; untouched base files keep STATUS_ON_STORAGE).
//
// Each save writes the full inode table plus only the changed bodies, in ONE
// IndexedDB transaction, so a killed tab leaves either the old or the new state.
//
// Restore is lazy: saved bodies stay in IndexedDB. Each restored file becomes an
// "on storage" inode whose key is `journal:<id>`, exactly like a base file whose key is
// its hash, and is read only when Linux or the desktop opens it. Boot time and memory
// therefore do not grow with the number of packages installed.
import { S_IFMT, S_IFREG, STATUS_ON_STORAGE, STATUS_UNLINKED, type V86Filesystem } from "./v86-internals";


const LAZY = "lazy";

/** One database per base image: inode ids come from that image's fs.json order. */
const DB_PREFIX = "RicedOSRootfs-";
const FORMAT = 1;
/** Storage key prefix of a restored file whose body is still in IndexedDB. */
export const JOURNAL_KEY = "journal:";
interface Snapshot {
  key: "current";
  format: number;
  baseHash: string;
  savedAt: number;
  qid: number;
  totalSize: number;
  usedSize: number;
  inodes: unknown[][];
  dataIds: number[];
  dataBytes: number;
}
export interface JournalStatus {
  restored: boolean;
  restoredAt: number;
  lastSavedAt: number;
  pending: boolean;
  savedBytes: number;
  files: number;
  error: string;
}

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("meta", { keyPath: "key" });
      request.result.createObjectStore("data");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error("The save was aborted."));
});
const ask = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export const journalName = (baseHash: string) => DB_PREFIX + baseHash.slice(0, 16);
export function deleteDatabase(name: string) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}
/** Journals left behind by earlier base images (after a rootfs rebuild). */
export async function staleJournals(current: string) {
  if (!indexedDB.databases) return [];
  return (await indexedDB.databases()).map((db) => db.name || "").filter((name) => name.startsWith(DB_PREFIX) && name !== current);
}

// ---- Portable machine files --------------------------------------------------------
// Everything the journal holds, in one gzip file: a header (format, base image, inode
// table, body index) followed by the bodies. Importing it into another browser, or after
// a reset, recreates the same Linux: files, settings and installed packages.
const MACHINE_MAGIC = "RicedOS-machine";
interface MachineHeader { magic: string; version: 1; baseHash: string; exportedAt: number; snapshot: Snapshot; bodies: [id: number, length: number][] }

async function gzip(blob: Blob) {
  return new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
async function gunzip(blob: Blob) {
  return new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

export class Journal {
  private db: IDBDatabase | null = null;
  private fs: V86Filesystem | null = null;
  private baseHash = "";
  name = "";
  private dirty = new Set<number>();
  private structural = false;
  /** id -> stamp of the body last written, to skip unchanged files. */
  private saved = new Map<number, string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstPending = 0;
  private fingerprint = 0;
  private saving: Promise<void> | null = null;
  private watch: ReturnType<typeof setInterval> | null = null;
  private disabled = false;
  status: JournalStatus = { restored: false, restoredAt: 0, lastSavedAt: 0, pending: false, savedBytes: 0, files: 0, error: "" };
  onStatus: () => void = () => {};

  /** Apply the saved state to a freshly loaded base tree, before the guest boots. */
  async restore(fs: V86Filesystem, baseHash: string): Promise<"restored" | "fresh"> {
    this.fs = fs;
    this.baseHash = baseHash;
    this.name = journalName(baseHash);
    this.db = await open(this.name);
    const snapshot = await ask(this.db.transaction("meta").objectStore("meta").get("current")) as Snapshot | undefined;
    if (!snapshot || snapshot.format !== FORMAT || snapshot.baseHash !== baseHash) return "fresh";
    const inodes = snapshot.inodes.map((state) => {
      const inode = fs.CreateInode();
      inode.set_state(state);
      return inode;
    });
    fs.inodes = inodes;
    fs.inodedata = {};
    for (const id of snapshot.dataIds) {
      const inode = inodes[id];
      if (!inode) continue;
      inode.status = STATUS_ON_STORAGE;
      inode.sha256sum = JOURNAL_KEY + id;
      this.saved.set(id, LAZY);
    }
    fs.qidcounter.last_qidnumber = snapshot.qid;
    fs.total_size = snapshot.totalSize;
    fs.used_size = snapshot.usedSize;
    this.status = { ...this.status, restored: true, restoredAt: snapshot.savedAt, lastSavedAt: snapshot.savedAt, savedBytes: snapshot.dataBytes, files: snapshot.dataIds.length };
    return "restored";
  }

  /** Body of a restored file, read from IndexedDB when the file is first opened. */
  async body(key: string): Promise<Uint8Array> {
    const id = Number(key.slice(JOURNAL_KEY.length));
    const size = this.fs?.inodes[id]?.size ?? 0;
    const stored = this.db ? await ask(this.db.transaction("data").objectStore("data").get(id)) as Uint8Array | undefined : undefined;
    if (stored) return stored.length >= size ? stored : (() => { const padded = new Uint8Array(size); padded.set(stored); return padded; })();
    console.warn(`Journal body ${id} is missing; serving zeros.`);
    return new Uint8Array(size);
  }

  /** Every saved change as one compressed file. Flushes pending changes first. */
  async exportMachine(): Promise<Blob> {
    await this.flush();
    if (!this.db) throw new Error("Linux has not started yet.");
    const snapshot = await ask(this.db.transaction("meta").objectStore("meta").get("current")) as Snapshot | undefined;
    if (!snapshot) throw new Error("There are no saved changes to export yet.");
    const store = this.db.transaction("data").objectStore("data");
    const bodies = await Promise.all(snapshot.dataIds.map((id) => ask(store.get(id)) as Promise<Uint8Array | undefined>));
    const index: [number, number][] = [];
    const parts: Uint8Array[] = [];
    snapshot.dataIds.forEach((id, i) => { const body = bodies[i] ?? new Uint8Array(0); index.push([id, body.length]); parts.push(body); });
    const header: MachineHeader = { magic: MACHINE_MAGIC, version: 1, baseHash: this.baseHash, exportedAt: Date.now(), snapshot, bodies: index };
    const json = new TextEncoder().encode(JSON.stringify(header));
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, json.length, true);
    return gzip(new Blob([length, json, ...parts] as BlobPart[]));
  }

  /**
   * Replace this browser's saved changes with a machine file. The caller reloads right
   * after: saving is disabled so the running machine cannot overwrite the import.
   */
  async importMachine(file: Blob): Promise<{ files: number; bytes: number; exportedAt: number }> {
    if (!this.db) throw new Error("Linux has not started yet.");
    let bytes: Uint8Array;
    try { bytes = await gunzip(file); } catch { throw new Error("This is not a RicedOS machine file."); }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = bytes.length >= 4 ? view.getUint32(0, true) : 0;
    let header: MachineHeader;
    try { header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))); } catch { throw new Error("This is not a RicedOS machine file."); }
    if (header.magic !== MACHINE_MAGIC || header.version !== 1) throw new Error("This is not a RicedOS machine file.");
    if (header.baseHash !== this.baseHash)
      throw new Error("This machine was saved from a different Debian base image, so its file ids do not match this one.");
    const total = header.bodies.reduce((sum, [, length]) => sum + length, 0);
    if (4 + size + total !== bytes.length) throw new Error("The machine file is damaged or truncated.");
    this.disable();
    const tx = this.db.transaction(["meta", "data"], "readwrite");
    const data = tx.objectStore("data");
    data.clear();
    let offset = 4 + size;
    for (const [id, length] of header.bodies) {
      data.put(bytes.slice(offset, offset + length), id);
      offset += length;
    }
    tx.objectStore("meta").put({ ...header.snapshot, key: "current", savedAt: Date.now() });
    await done(tx);
    return { files: header.bodies.length, bytes: total, exportedAt: header.exportedAt };
  }

  /** Start watching for changes. Call after restore and after the desktop's own injections. */
  start() {
    this.fingerprint = this.computeFingerprint();
    // 9p setattr (chmod, chown, truncate, utime) mutates inodes without any hook; a cheap
    // fingerprint of the inode table catches those.
    this.watch = setInterval(() => {
      const next = this.computeFingerprint();
      if (next !== this.fingerprint) { this.fingerprint = next; this.structural = true; this.schedule(); }
    }, 3000);
  }
  /** Stop saving (used by a factory reset, so a pending save cannot undo it). */
  disable() {
    this.disabled = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.watch) clearInterval(this.watch);
    this.timer = null;
    this.watch = null;
  }
  changed(kind: "structure" | "content", ids: number[]) {
    if (this.disabled) return;
    if (kind === "content") for (const id of ids) this.dirty.add(id);
    else this.structural = true;
    this.schedule();
  }
  private schedule() {
    if (!this.status.pending) { this.status.pending = true; this.onStatus(); }
    const now = Date.now();
    if (!this.firstPending) this.firstPending = now;
    if (this.timer) clearTimeout(this.timer);
    // Debounce bursts (compiles, package installs), but never wait more than 8 s.
    const wait = Math.max(0, Math.min(1500, this.firstPending + 8000 - now));
    this.timer = setTimeout(() => void this.flush(), wait);
  }
  private stamp(id: number) {
    const inode = this.fs!.inodes[id];
    const data = this.fs!.inodedata[id];
    return `${inode.size}:${data?.byteLength ?? -1}:${inode.mtime}:${inode.qid.version}`;
  }
  private computeFingerprint() {
    let hash = 0;
    const inodes = this.fs!.inodes;
    for (let i = 0; i < inodes.length; i++) {
      const n = inodes[i];
      hash = (Math.imul(hash, 31) + (n.mode ^ (n.uid << 3) ^ (n.gid << 7) ^ n.mtime ^ n.ctime ^ n.size ^ (n.status << 11) ^ (n.nlinks << 13) ^ (n.direntries.size << 17))) | 0;
    }
    return (Math.imul(hash, 31) + inodes.length) | 0;
  }

  /** Write the current state now. Safe to call repeatedly. */
  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.disabled || !this.db || !this.fs || (!this.structural && !this.dirty.size && !this.status.pending)) return;
    if (this.saving) { await this.saving; if (this.dirty.size || this.structural) return this.flush(); return; }
    this.saving = this.write().finally(() => { this.saving = null; });
    return this.saving;
  }
  private async write() {
    const fs = this.fs!;
    const dirty = this.dirty;
    this.dirty = new Set();
    this.structural = false;
    this.firstPending = 0;
    try {
      const dataIds: number[] = [];
      const writes: [number, Uint8Array][] = [];
      let dataBytes = 0;
      for (const key of Object.keys(fs.inodedata)) {
        const id = Number(key);
        const inode = fs.inodes[id];
        if (!inode || inode.status === STATUS_UNLINKED || inode.status === STATUS_ON_STORAGE || (inode.mode & S_IFMT) !== S_IFREG) continue;
        dataIds.push(id);
        const stamp = this.stamp(id);
        const body = fs.inodedata[id];
        dataBytes += Math.min(body.byteLength, inode.size);
        if (dirty.has(id) || this.saved.get(id) !== stamp) writes.push([id, body.slice(0, inode.size)]);
      }
      // Restored files nobody has modified: their bodies are already stored.
      for (const [id, stamp] of this.saved) {
        const inode = fs.inodes[id];
        if (stamp !== LAZY || !inode || fs.inodedata[id] || inode.status !== STATUS_ON_STORAGE
          || inode.sha256sum !== JOURNAL_KEY + id || (inode.mode & S_IFMT) !== S_IFREG) continue;
        dataIds.push(id);
        dataBytes += inode.size;
      }
      const inodes = fs.inodes.map((inode) => {
        const state = inode.get_state();
        state[2] = []; // Byte-range locks belong to live guest processes.
        return state;
      });
      const snapshot: Snapshot = {
        key: "current", format: FORMAT, baseHash: this.baseHash, savedAt: Date.now(),
        qid: fs.qidcounter.last_qidnumber, totalSize: fs.total_size, usedSize: fs.used_size,
        inodes, dataIds, dataBytes,
      };
      const live = new Set(dataIds);
      const tx = this.db!.transaction(["meta", "data"], "readwrite");
      const data = tx.objectStore("data");
      for (const [id, body] of writes) data.put(body, id);
      for (const id of [...this.saved.keys()]) if (!live.has(id)) { data.delete(id); this.saved.delete(id); }
      tx.objectStore("meta").put(snapshot);
      await done(tx);
      for (const [id] of writes) this.saved.set(id, this.stamp(id));
      this.fingerprint = this.computeFingerprint();
      this.status = { ...this.status, pending: !!(this.dirty.size || this.structural), lastSavedAt: snapshot.savedAt, savedBytes: dataBytes, files: dataIds.length, error: "" };
    } catch (error) {
      for (const id of dirty) this.dirty.add(id);
      this.structural = true;
      const message = error instanceof Error ? error.message : String(error);
      this.status = { ...this.status, pending: true, error: /quota/i.test(message) ? "Browser storage is full. Free space or download a backup." : message };
      setTimeout(() => this.schedule(), 10_000);
    }
    this.onStatus();
  }
}

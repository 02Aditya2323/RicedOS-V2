// Persistence for the shared 9p root, entirely in IndexedDB.
//
// The base Debian tree never changes and stays on the server (hash-named files,
// fetched on demand). What changes is small: the inode table and the bodies of
// files the guest or the desktop created or modified (v86 keeps those in
// fs.inodedata with status STATUS_OK; untouched base files keep STATUS_ON_STORAGE).
//
// Each save writes the full inode table plus only the changed bodies, in ONE
// IndexedDB transaction, so a killed tab leaves either the old or the new state.
import { S_IFMT, S_IFREG, STATUS_ON_STORAGE, STATUS_UNLINKED, type V86Filesystem } from "./v86-internals";


/** One database per base image: inode ids come from that image's fs.json order. */
const DB_PREFIX = "RicedOSRootfs-";
const FORMAT = 1;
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
    const store = this.db.transaction("data").objectStore("data");
    const bodies = await Promise.all(snapshot.dataIds.map((id) => ask(store.get(id)) as Promise<Uint8Array | undefined>));
    const inodes = snapshot.inodes.map((state) => {
      const inode = fs.CreateInode();
      inode.set_state(state);
      return inode;
    });
    fs.inodes = inodes;
    fs.inodedata = {};
    snapshot.dataIds.forEach((id, index) => {
      const body = bodies[index];
      if (body) { fs.inodedata[id] = body; this.saved.set(id, this.stamp(id)); }
      else if (inodes[id]) inodes[id].size = 0; // Should not happen; never expose stale sizes.
    });
    fs.qidcounter.last_qidnumber = snapshot.qid;
    fs.total_size = snapshot.totalSize;
    fs.used_size = snapshot.usedSize;
    this.status = { ...this.status, restored: true, restoredAt: snapshot.savedAt, lastSavedAt: snapshot.savedAt, savedBytes: snapshot.dataBytes, files: snapshot.dataIds.length };
    return "restored";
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

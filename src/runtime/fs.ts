// The desktop's view of the Linux root filesystem: the same in-memory 9p tree
// the guest kernel mounts, accessed with direct function calls (no guest round trip).
import {
  S_IFDIR, S_IFLNK, S_IFMT, S_IFREG, STATUS_UNLINKED,
  type Inode, type V86Filesystem,
} from "./v86-internals";

export interface FileEntry {
  name: string;
  path: string;
  directory: boolean;
  symlink: boolean;
  size: number;
  modified: number;
  mode: string;
  /** Lives only in the running kernel (proc, sysfs, tmpfs, devtmpfs): read-only here. */
  virtual?: boolean;
}

/** Guest mounts that hide the 9p tree beneath them. */
export const LIVE_MOUNTS = ["/dev", "/proc", "/sys", "/run", "/tmp"];
export const isLivePath = (path: string) => LIVE_MOUNTS.some((root) => path === root || path.startsWith(root + "/"));

const PROTECTED = new Set(["/", "/home", "/home/user", "/tmp", "/usr", "/bin", "/sbin", "/lib", "/etc", "/dev", "/proc", "/sys", "/run", "/var", "/boot", "/root"]);
export const TEXT_LIMIT = 2 * 1024 * 1024;
export const TRANSFER_LIMIT = 256 * 1024 * 1024;

export class FsError extends Error {}
const fail = (message: string): never => { throw new FsError(message); };

export function fileMode(mode: number): string {
  const type = mode & S_IFMT;
  const kind = type === S_IFDIR ? "d" : type === S_IFLNK ? "l" : type === 0o020000 ? "c" : type === 0o060000 ? "b" : type === 0o010000 ? "p" : type === 0o140000 ? "s" : "-";
  const bit = (mask: number, char: string) => (mode & mask ? char : "-");
  const special = (exec: number, flag: number, set: string) =>
    mode & flag ? (mode & exec ? set : set.toUpperCase()) : bit(exec, "x");
  return kind +
    bit(0o400, "r") + bit(0o200, "w") + special(0o100, 0o4000, "s") +
    bit(0o040, "r") + bit(0o020, "w") + special(0o010, 0o2000, "s") +
    bit(0o004, "r") + bit(0o002, "w") + special(0o001, 0o1000, "t");
}

export async function sha256Hex(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const joinPath = (dir: string, name: string) => (dir === "/" ? "" : dir) + "/" + name;
export const parentPath = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export type ChangeKind = "structure" | "content";
export interface ChangeListener { (kind: ChangeKind, ids: number[]): void }

export class RootFS {
  readonly fs: V86Filesystem;
  /** child inode id -> parent directory id, maintained from v86's own link/unlink calls. */
  private parents = new Map<number, number>();
  /** Set while the desktop itself mutates the tree, so its changes are not reported twice. */
  quiet = 0;

  constructor(fs: V86Filesystem) {
    this.fs = fs;
    this.indexParents();
  }

  // ---- Change tracking -------------------------------------------------------
  private indexParents() {
    this.parents.clear();
    this.fs.inodes.forEach((inode, id) => {
      if ((inode.mode & S_IFMT) !== S_IFDIR || inode.status === STATUS_UNLINKED) return;
      for (const [name, child] of inode.direntries) if (name !== "." && name !== "..") this.parents.set(child, id);
    });
  }
  /** Hook v86's tree mutations. Call once, after any state restore. */
  observe(onChange: ChangeListener) {
    this.indexParents();
    const fs = this.fs;
    const link = fs.link_under_dir.bind(fs);
    const unlink = fs.unlink_from_dir.bind(fs);
    fs.link_under_dir = (parentId, id, name) => {
      link(parentId, id, name);
      this.parents.set(id, parentId);
      onChange("structure", [parentId]);
    };
    fs.unlink_from_dir = (parentId, name) => {
      const id = fs.inodes[parentId]?.direntries.get(name);
      unlink(parentId, name);
      if (id !== undefined && this.parents.get(id) === parentId) this.parents.delete(id);
      onChange("structure", [parentId]);
    };
    const notify = fs.NotifyListeners.bind(fs);
    fs.NotifyListeners = (id, action, info) => {
      notify(id, action, info);
      if (action === "write") onChange("content", [id]);
    };
  }
  /** Absolute path of an inode, or null if it is no longer linked. */
  pathOf(id: number): string | null {
    const parts: string[] = [];
    let current = id;
    for (let depth = 0; current !== 0; depth++) {
      const parent = this.parents.get(current);
      if (parent === undefined || depth > 256) return null;
      let found: string | null = null;
      for (const [name, child] of this.fs.inodes[parent].direntries) if (child === current && name !== "." && name !== "..") { found = name; break; }
      if (found === null) return null;
      parts.unshift(found);
      current = parent;
    }
    return "/" + parts.join("/");
  }

  // ---- Path resolution -------------------------------------------------------
  private resolve(path: string, followFinal = true): string {
    if (typeof path !== "string" || !path.startsWith("/") || path.includes("\0")) fail("Use an absolute path without null characters.");
    const pending = path.split("/").filter(Boolean);
    const parts: string[] = [];
    let links = 0;
    while (pending.length) {
      const part = pending.shift()!;
      if (part === ".") continue;
      if (part === "..") { parts.pop(); continue; }
      parts.push(part);
      const current = "/" + parts.join("/");
      if (isLivePath(current)) fail(`${current} lives in the running kernel, not the shared root.`);
      const { id } = this.fs.SearchPath(current);
      if (id < 0) {
        if (pending.length) fail(`No such folder: ${current}`);
        return current;
      }
      const inode = this.fs.GetInode(id);
      const type = inode.mode & S_IFMT;
      if (type === S_IFLNK && (pending.length || followFinal)) {
        if (++links > 40) fail(`Too many levels of symbolic links: ${path}`);
        parts.pop();
        if (inode.symlink.startsWith("/")) parts.length = 0;
        pending.unshift(...inode.symlink.split("/").filter(Boolean));
      } else if (pending.length && type !== S_IFDIR) {
        fail(`Not a folder: ${current}`);
      }
    }
    return "/" + parts.join("/");
  }
  private lookup(path: string, followFinal = true) {
    const resolved = this.resolve(path, followFinal);
    const { id } = this.fs.SearchPath(resolved);
    if (id < 0) fail(`No such file or folder: ${path}`);
    return { id, inode: this.fs.GetInode(id), resolved };
  }
  private parentOf(path: string) {
    const resolved = this.resolve(path, false);
    if (resolved === "/") fail("The root folder cannot be changed.");
    if (isLivePath(resolved)) fail(`${parentPath(resolved)} is a live kernel filesystem; change it from a terminal.`);
    const parent = this.lookup(parentPath(resolved));
    if ((parent.inode.mode & S_IFMT) !== S_IFDIR) fail("The parent is not a folder.");
    return { parentId: parent.id, name: baseName(resolved), resolved };
  }
  exists(path: string) {
    try { this.lookup(path, false); return true; } catch { return false; }
  }
  kind(path: string): "file" | "directory" | "symlink" | "other" | null {
    try {
      const type = this.lookup(path, false).inode.mode & S_IFMT;
      return type === S_IFREG ? "file" : type === S_IFDIR ? "directory" : type === S_IFLNK ? "symlink" : "other";
    } catch { return null; }
  }
  isDirectory(path: string) {
    try { return (this.lookup(path).inode.mode & S_IFMT) === S_IFDIR; } catch { return false; }
  }

  // ---- Reading -------------------------------------------------------------
  private entry(path: string, name: string, inode: Inode): FileEntry {
    const type = inode.mode & S_IFMT;
    let directory = type === S_IFDIR;
    if (type === S_IFLNK) directory = this.isDirectory(path);
    return { name, path, directory, symlink: type === S_IFLNK, size: inode.size, modified: inode.mtime, mode: fileMode(inode.mode) };
  }
  list(path: string): FileEntry[] {
    const { inode, resolved } = this.lookup(path);
    if ((inode.mode & S_IFMT) !== S_IFDIR) fail(`Not a folder: ${path}`);
    const base = path === "/" ? "" : path.replace(/\/+$/, "");
    const entries: FileEntry[] = [];
    for (const [name, id] of inode.direntries) {
      if (name === "." || name === "..") continue;
      const child = `${base}/${name}`;
      const item = this.entry(child, name, this.fs.GetInode(id));
      if (resolved === "/" && LIVE_MOUNTS.includes(`/${name}`)) { item.virtual = true; item.directory = true; }
      entries.push(item);
    }
    return entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }
  stat(path: string): FileEntry {
    const { inode } = this.lookup(path, false);
    return this.entry(path, baseName(path) || "/", inode);
  }
  async read(path: string, limit = TRANSFER_LIMIT): Promise<Uint8Array> {
    const { inode, resolved } = this.lookup(path);
    if ((inode.mode & S_IFMT) !== S_IFREG) fail("Only regular files can be opened or downloaded.");
    if (inode.size > limit) fail(`The file exceeds the size limit (${Math.round(limit / 1048576)} MiB).`);
    const bytes = await this.fs.read_file(resolved);
    if (bytes === null) fail(`No such file: ${path}`);
    return bytes!.slice(0, inode.size);
  }
  async readText(path: string) {
    const bytes = await this.read(path, TEXT_LIMIT);
    if (bytes.includes(0)) fail("This is a binary file. Use Download.");
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { return fail("This file is not valid UTF-8 text. Use Download."); }
    return { text, revision: await sha256Hex(bytes) };
  }
  readLink(path: string) {
    const { inode } = this.lookup(path, false);
    if ((inode.mode & S_IFMT) !== S_IFLNK) fail("Not a symbolic link.");
    return inode.symlink;
  }

  // ---- Writing ---------------------------------------------------------------
  private touch(id: number) {
    const inode = this.fs.GetInode(id);
    inode.mtime = inode.ctime = Math.floor(Date.now() / 1000);
    inode.qid.version++;
  }
  private async writeInode(id: number, bytes: Uint8Array) {
    // Overwrite in place: keeps the inode, its permissions, hard links and open guest handles.
    await this.fs.ChangeSize(id, bytes.length);
    await this.fs.Write(id, 0, bytes.length, bytes);
    this.touch(id);
  }
  /** Write a regular file, creating it when missing. Follows a final symbolic link. */
  async write(path: string, bytes: Uint8Array, options: { exclusive?: boolean; mode?: number } = {}) {
    const resolved = this.resolve(path);
    const { parentId, name } = this.parentOf(resolved);
    const existing = this.fs.Search(parentId, name);
    if (existing >= 0) {
      if (options.exclusive) fail("A file with this name already exists.");
      if ((this.fs.GetInode(existing).mode & S_IFMT) !== S_IFREG) fail(`Not a regular file: ${path}`);
      await this.writeInode(existing, bytes);
      return existing;
    }
    const id = await this.fs.CreateBinaryFile(name, parentId, bytes);
    if (options.mode !== undefined) this.fs.GetInode(id).mode = S_IFREG | (options.mode & 0o7777);
    return id;
  }
  /** Save editor text only if the file still has the revision the editor loaded. */
  async writeText(path: string, text: string, revision: string) {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > TEXT_LIMIT) fail("Text files must be 2 MiB or smaller.");
    const { id } = this.lookup(path);
    if ((this.fs.GetInode(id).mode & S_IFMT) !== S_IFREG) fail("Only regular files can be saved.");
    const current = await this.read(path, TEXT_LIMIT);
    if ((await sha256Hex(current)) !== revision) fail("The file changed outside this editor. Reload it before saving.");
    await this.writeInode(id, bytes);
    return { revision: await sha256Hex(bytes) };
  }
  mkdir(path: string) {
    const { parentId, name } = this.parentOf(path);
    if (this.fs.Search(parentId, name) >= 0) fail("A file or folder with this name already exists.");
    return this.fs.CreateDirectory(name, parentId);
  }
  /** mkdir -p; returns the folder's inode id. */
  mkdirs(path: string) {
    let current = "";
    for (const part of path.split("/").filter(Boolean)) {
      current += "/" + part;
      const kind = this.kind(current);
      if (kind === null) this.mkdir(current);
      else if (!this.isDirectory(current)) fail(`Not a folder: ${current}`);
    }
    return this.lookup(path).id;
  }
  symlink(path: string, target: string) {
    const { parentId, name } = this.parentOf(path);
    if (this.fs.Search(parentId, name) >= 0) fail("The destination already exists.");
    return this.fs.CreateSymlink(name, parentId, target);
  }
  chmod(path: string, mode: number) {
    const { id, inode } = this.lookup(path);
    inode.mode = (inode.mode & S_IFMT) | (mode & 0o7777);
    this.touch(id);
  }
  chown(path: string, uid: number, gid: number, follow = true) {
    const { id, inode } = this.lookup(path, follow);
    inode.uid = uid; inode.gid = gid;
    this.touch(id);
  }
  async rename(from: string, to: string) {
    const source = this.parentOf(from);
    const target = this.parentOf(to);
    if (this.fs.Search(source.parentId, source.name) < 0) fail(`No such file or folder: ${from}`);
    if (source.resolved === target.resolved) return;
    if (this.fs.Search(target.parentId, target.name) >= 0) fail("The destination already exists.");
    if (target.resolved.startsWith(source.resolved + "/")) fail("A folder cannot be moved into itself.");
    const result = await this.fs.Rename(source.parentId, source.name, target.parentId, target.name);
    if (result !== 0) fail(`Rename failed (error ${-result}).`);
  }
  async copy(from: string, to: string) {
    const source = this.lookup(from, false);
    const target = this.parentOf(to);
    if (this.fs.Search(target.parentId, target.name) >= 0) fail("The destination already exists.");
    const type = source.inode.mode & S_IFMT;
    if (type === S_IFDIR) {
      const real = this.resolve(from);
      const destinationParent = this.resolve(parentPath(target.resolved));
      if (destinationParent === real || destinationParent.startsWith(real + "/")) fail("A folder cannot be copied into itself.");
    }
    await this.copyNode(source.id, target.resolved);
  }
  private async copyNode(id: number, to: string) {
    const inode = this.fs.GetInode(id);
    const type = inode.mode & S_IFMT;
    let created: number;
    if (type === S_IFLNK) created = this.symlink(to, inode.symlink);
    else if (type === S_IFDIR) {
      created = this.mkdir(to);
      for (const [name, child] of [...inode.direntries]) {
        if (name === "." || name === "..") continue;
        await this.copyNode(child, joinPath(to, name));
      }
    } else if (type === S_IFREG) {
      const path = this.pathOf(id);
      const bytes = path ? await this.fs.read_file(path) : await this.fs.Read(id, 0, inode.size);
      created = await this.write(to, (bytes ?? new Uint8Array(0)).slice(0, inode.size), { exclusive: true });
    } else return fail("Only files, folders and links can be copied.");
    const copy = this.fs.GetInode(created);
    copy.mode = (copy.mode & S_IFMT) | (inode.mode & 0o7777);
    copy.mtime = inode.mtime;
  }
  remove(path: string) {
    const resolved = this.resolve(path, false);
    if (PROTECTED.has(resolved)) fail("This system folder cannot be deleted.");
    const { parentId, name } = this.parentOf(resolved);
    const id = this.fs.Search(parentId, name);
    if (id < 0) fail(`No such file or folder: ${path}`);
    this.removeNode(parentId, name, id);
  }
  private removeNode(parentId: number, name: string, id: number) {
    const inode = this.fs.GetInode(id);
    if ((inode.mode & S_IFMT) === S_IFDIR) {
      for (const [child, childId] of [...inode.direntries]) {
        if (child !== "." && child !== "..") this.removeNode(id, child, childId);
      }
    }
    const result = this.fs.Unlink(parentId, name);
    if (result !== 0) fail(`Delete failed (error ${-result}).`);
  }
  /** Bytes of every changed or created file currently held in memory. */
  dirtyBytes() {
    let total = 0;
    for (const data of Object.values(this.fs.inodedata)) total += data.byteLength;
    return total;
  }
}

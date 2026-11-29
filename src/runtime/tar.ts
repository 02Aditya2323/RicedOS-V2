// Minimal POSIX tar (ustar + pax long names) with gzip via the browser's
// CompressionStream. Used for home backups, snapshots and restores, entirely in JS.
import { FsError, joinPath, type RootFS } from "./fs";
import { S_IFDIR, S_IFLNK, S_IFMT, S_IFREG } from "./v86-internals";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const BLOCK = 512;

function octal(value: number, length: number) {
  return value.toString(8).padStart(length - 1, "0").slice(-(length - 1)) + "\0";
}
function header(fields: { name: string; mode: number; uid: number; gid: number; size: number; mtime: number; type: string; linkname?: string }) {
  const block = new Uint8Array(BLOCK);
  const put = (text: string, offset: number, length: number) => block.set(encoder.encode(text).subarray(0, length), offset);
  put(fields.name, 0, 100);
  put(octal(fields.mode & 0o7777, 8), 100, 8);
  put(octal(fields.uid, 8), 108, 8);
  put(octal(fields.gid, 8), 116, 8);
  put(octal(fields.size, 12), 124, 12);
  put(octal(Math.max(0, Math.floor(fields.mtime)), 12), 136, 12);
  put("        ", 148, 8);
  put(fields.type, 156, 1);
  put(fields.linkname ?? "", 157, 100);
  put("ustar\x0000", 257, 8);
  put("user", 265, 32);
  put("user", 297, 32);
  let sum = 0;
  for (const byte of block) sum += byte;
  put(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
  return block;
}
function paxRecord(key: string, value: string) {
  const body = ` ${key}=${value}\n`;
  const size = encoder.encode(body).length;
  let length = size + String(size).length;
  while (length !== size + String(length).length) length = size + String(length).length;
  return `${length}${body}`;
}
const pad = (size: number) => new Uint8Array((BLOCK - (size % BLOCK)) % BLOCK);

/** Archive a folder as .tar.gz with the folder name as the single top-level entry. */
export async function archiveFolder(root: RootFS, path: string, limit = 512 * 1024 * 1024): Promise<Blob> {
  if (!root.isDirectory(path)) throw new FsError("Choose a folder to back up.");
  const parts: BlobPart[] = [];
  let total = 0, count = 0;
  const push = (bytes: Uint8Array) => { parts.push(bytes as Uint8Array<ArrayBuffer>); total += bytes.length; };
  const add = async (fsPath: string, name: string) => {
    if (++count > 50_000) throw new FsError("The folder has too many files to archive here.");
    const stat = root.fs.GetInode(root.fs.SearchPath(fsPath).id);
    const type = stat.mode & S_IFMT;
    const fields = { name, mode: stat.mode, uid: stat.uid, gid: stat.gid, size: 0, mtime: stat.mtime, type: "0", linkname: "" };
    let body: Uint8Array | null = null;
    if (type === S_IFDIR) { fields.type = "5"; fields.name = name + "/"; }
    else if (type === S_IFLNK) { fields.type = "2"; fields.linkname = stat.symlink; }
    else if (type === S_IFREG) { body = await root.read(fsPath); fields.size = body.length; }
    else return; // Devices, sockets and pipes are skipped, like a user-level backup.
    const pax: string[] = [];
    if (encoder.encode(fields.name).length > 99) pax.push(paxRecord("path", fields.name));
    if (encoder.encode(fields.linkname).length > 99) pax.push(paxRecord("linkpath", fields.linkname));
    if (pax.length) {
      const data = encoder.encode(pax.join(""));
      push(header({ ...fields, name: "PaxHeader", type: "x", size: data.length, linkname: "" }));
      push(data); push(pad(data.length));
    }
    push(header(fields));
    if (body) { push(body); push(pad(body.length)); }
    if (total > limit) throw new FsError("The archive would exceed 512 MiB.");
    if (type === S_IFDIR) for (const entry of root.list(fsPath)) await add(entry.path, `${name}/${entry.name}`);
  };
  const name = path.replace(/\/+$/, "").split("/").pop() || "root";
  await add(path, name);
  push(new Uint8Array(BLOCK * 2));
  const stream = new Blob(parts).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

interface Entry { name: string; type: string; mode: number; size: number; linkname: string; data: Uint8Array; mtime: number }

function* entries(tar: Uint8Array): Generator<Entry> {
  let offset = 0;
  let pax: Record<string, string> = {};
  let longName = "";
  const text = (start: number, length: number) => {
    const slice = tar.subarray(start, start + length);
    const end = slice.indexOf(0);
    return decoder.decode(end >= 0 ? slice.subarray(0, end) : slice);
  };
  const number = (start: number, length: number) => parseInt(text(start, length).trim() || "0", 8) || 0;
  while (offset + BLOCK <= tar.length) {
    const start = offset;
    if (tar.subarray(start, start + BLOCK).every((b) => b === 0)) return;
    const size = number(start + 124, 12);
    const type = String.fromCharCode(tar[start + 156] || 48);
    const prefix = text(start + 345, 155);
    let name = text(start, 100);
    if (prefix && text(start + 257, 5) === "ustar") name = `${prefix}/${name}`;
    const data = tar.subarray(start + BLOCK, start + BLOCK + size);
    offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    if (type === "x") {
      const body = decoder.decode(data);
      for (let i = 0; i < body.length;) {
        const space = body.indexOf(" ", i);
        const length = parseInt(body.slice(i, space), 10);
        if (!length) break;
        const record = body.slice(space + 1, i + length - 1);
        const eq = record.indexOf("=");
        pax[record.slice(0, eq)] = record.slice(eq + 1);
        i += length;
      }
      continue;
    }
    if (type === "g") continue;
    if (type === "L") { longName = decoder.decode(data).replace(/\0+$/, ""); continue; }
    const entry: Entry = {
      name: pax.path || longName || name, type, mode: number(start + 100, 8), size,
      linkname: pax.linkpath || text(start + 157, 100), data, mtime: number(start + 136, 12),
    };
    pax = {};
    longName = "";
    yield entry;
  }
}

/** Extract a snapshot into a new folder below `base`; never overwrites existing work. */
export async function restoreArchive(root: RootFS, archive: Blob, base: string, label: string, owner: { uid: number; gid: number }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/.test(label)) throw new FsError("Use letters, numbers, dots, dashes or underscores for the restored folder name.");
  if (archive.size > 100 * 1024 * 1024) throw new FsError("Restore archives must be 100 MiB or smaller.");
  let tar: Uint8Array;
  try { tar = new Uint8Array(await new Response(archive.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()); }
  catch { throw new FsError("This is not a .tar.gz archive."); }
  if (tar.length > 512 * 1024 * 1024) throw new FsError("The archive exceeds 512 MiB unpacked.");
  const validated: { entry: Entry; relative: string }[] = [];
  const seen = new Set<string>();
  let top: string | null = null;
  for (const entry of entries(tar)) {
    const clean = entry.name.replace(/\/+$/, "");
    const parts = clean.split("/");
    if (entry.name.startsWith("/") || parts.some((part) => part === "" || part === "." || part === "..")) throw new FsError("The archive contains an unsafe path.");
    if (top === null) {
      top = parts[0];
      if (entry.type !== "5" || parts.length !== 1) throw new FsError("The archive must start with one top-level folder.");
    }
    if (parts[0] !== top) throw new FsError("The archive must contain one top-level folder.");
    const relative = parts.slice(1).join("/");
    if (seen.has(relative)) throw new FsError("The archive contains duplicate paths.");
    seen.add(relative);
    if (entry.type === "2") {
      if (!entry.linkname || entry.linkname.startsWith("/")) throw new FsError("The archive contains an unsafe symbolic link.");
      const target = [...relative.split("/").slice(0, -1), ...entry.linkname.split("/")];
      const stack: string[] = [];
      for (const part of target) { if (part === "..") { if (!stack.length) throw new FsError("A symbolic link points outside the restored folder."); stack.pop(); } else if (part && part !== ".") stack.push(part); }
    } else if (!["0", "\0", "5", "7"].includes(entry.type)) throw new FsError("This archive contains unsupported links or device files.");
    if (validated.length >= 20_000) throw new FsError("The archive has too many files.");
    validated.push({ entry, relative });
  }
  if (!top) throw new FsError("The archive is empty.");
  root.mkdirs(base);
  let destination = "";
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = joinPath(base, attempt ? `${label}-${attempt + 1}` : label);
    if (!root.exists(candidate)) { destination = candidate; break; }
  }
  if (!destination) throw new FsError("Too many restored copies with this name.");
  root.mkdir(destination);
  try {
    for (const { entry, relative } of validated) {
      if (!relative) continue;
      const target = joinPath(destination, relative);
      if (entry.type === "5") { root.mkdirs(target); root.chmod(target, entry.mode & 0o777 || 0o755); }
      else if (entry.type === "2") root.symlink(target, entry.linkname);
      else {
        root.mkdirs(target.slice(0, target.lastIndexOf("/")));
        await root.write(target, entry.data.slice(), { exclusive: true, mode: entry.mode & 0o777 || 0o644 });
      }
      root.chown(target, owner.uid, owner.gid, false);
    }
    root.chown(destination, owner.uid, owner.gid);
  } catch (error) {
    try { root.remove(destination); } catch { /* keep the original error */ }
    throw error;
  }
  return destination;
}

export const isRegular = (mode: number) => (mode & S_IFMT) === S_IFREG;

import { V86Runtime } from './V86Runtime';
import type { Inode, V86Filesystem } from './v86-filesystem';

export interface FileInfo {
  name: string; path: string; size: number; mode: number;
  isDirectory: boolean; isFile: boolean; isSymlink: boolean;
  linkTarget?: string; uid: number; gid: number; mtime: number;
  isVirtual?: boolean;
}

/** The desktop sees the same 9p root as Linux. No ext2 parsing or guest RPC. */
export class RiseFS {
  private static instance: RiseFS | null = null;
  private runtime = V86Runtime.getInstance();
  public static getInstance(): RiseFS { return this.instance ??= new RiseFS(); }
  // Never cache fs9p: a restarted machine has a different filesystem instance.
  private getFS(): V86Filesystem { return this.runtime.getFilesystem(); }

  private resolve(path: string, followFinal = true): string {
    if (!path.startsWith('/') || path.includes('\0')) throw new Error('Expected an absolute Unix path.');
    const fs = this.getFS();
    const pending = path.split('/').filter(Boolean);
    const parts: string[] = [];
    let links = 0;
    while (pending.length) {
      const part = pending.shift()!;
      if (part === '.') continue;
      if (part === '..') { parts.pop(); continue; }
      parts.push(part);
      if (['dev', 'proc', 'sys'].includes(parts[0])) throw new Error(`/${parts[0]} is a live kernel mount; it is not stored in the 9p tree.`);
      const current = '/' + parts.join('/');
      const entry = fs.SearchPath(current);
      if (entry.id < 0) {
        if (pending.length) throw new Error(`Directory not found: ${current}`);
        return current;
      }
      const inode = fs.GetInode(entry.id);
      if ((inode.mode & 0o170000) === 0o120000 && (pending.length || followFinal)) {
        if (++links > 40) throw new Error(`Too many symbolic links: ${path}`);
        parts.pop();
        if (inode.symlink.startsWith('/')) parts.length = 0;
        pending.unshift(...inode.symlink.split('/').filter(Boolean));
      } else if (pending.length && (inode.mode & 0o170000) !== 0o040000) {
        throw new Error(`Not a directory: ${current}`);
      }
    }
    return '/' + parts.join('/');
  }

  private entry(path: string, followFinal = true): { fs: V86Filesystem; id: number; inode: Inode; resolved: string } {
    const fs = this.getFS();
    const resolved = this.resolve(path, followFinal);
    const { id } = fs.SearchPath(resolved);
    if (id < 0) throw new Error(`Path not found: ${path}`);
    return { fs, id, inode: fs.GetInode(id), resolved };
  }

  private info(path: string, inode: Inode): FileInfo {
    const type = inode.mode & 0o170000;
    return {
      name: path.split('/').filter(Boolean).pop() || '/', path,
      size: inode.size, mode: inode.mode, uid: inode.uid, gid: inode.gid, mtime: inode.mtime,
      isDirectory: type === 0o040000, isFile: type === 0o100000, isSymlink: type === 0o120000,
      ...(type === 0o120000 ? { linkTarget: inode.symlink } : {}),
    };
  }
  public async stat(path: string): Promise<FileInfo> { return this.info(path, this.entry(path).inode); }
  public async lstat(path: string): Promise<FileInfo> { return this.info(path, this.entry(path, false).inode); }
  public async listDirectory(path: string): Promise<FileInfo[]> {
    const { fs, inode, resolved } = this.entry(path);
    if ((inode.mode & 0o170000) !== 0o040000) throw new Error(`Not a directory: ${path}`);
    return Promise.all(fs.read_dir(resolved)!.map(name => {
      const child = `${resolved === '/' ? '' : resolved}/${name}`;
      if (resolved === '/' && ['dev', 'proc', 'sys'].includes(name)) {
        return { ...this.info(child, fs.GetInode(fs.SearchPath(child).id)), isVirtual: true };
      }
      return this.lstat(child);
    }));
  }
  public async readFile(path: string): Promise<Uint8Array> {
    const { fs, inode, resolved } = this.entry(path);
    if ((inode.mode & 0o170000) !== 0o100000) throw new Error(`Not a regular file: ${path}`);
    const bytes = await fs.read_file(resolved);
    if (bytes === null) throw new Error(`File not found: ${path}`);
    return bytes.slice();
  }
  public async readFileText(path: string): Promise<string> { return new TextDecoder().decode(await this.readFile(path)); }

  private parent(path: string): { fs: V86Filesystem; parentId: number; name: string; resolved: string } {
    const resolved = this.resolve(path, false);
    if (resolved === '/') throw new Error('Cannot change the root directory.');
    const split = resolved.lastIndexOf('/');
    const parent = this.entry(resolved.slice(0, split) || '/');
    if ((parent.inode.mode & 0o170000) !== 0o040000) throw new Error('Parent is not a directory.');
    return { fs: parent.fs, parentId: parent.id, name: resolved.slice(split + 1), resolved };
  }
  public async writeFile(path: string, bytes: Uint8Array): Promise<void> {
    const resolved = this.resolve(path);
    const { fs, parentId, name } = this.parent(resolved);
    let { id } = fs.SearchPath(resolved);
    if (id < 0) id = await fs.CreateBinaryFile(name, parentId, bytes);
    else {
      if ((fs.GetInode(id).mode & 0o170000) !== 0o100000) throw new Error(`Not a regular file: ${path}`);
      // Preserve the inode, permissions, open handles and hard links on overwrite.
      await fs.ChangeSize(id, bytes.length);
      await fs.Write(id, 0, bytes.length, bytes);
    }
    const inode = fs.GetInode(id);
    inode.mtime = inode.ctime = Math.floor(Date.now() / 1000);
    inode.qid.version++;
  }
  public async writeFileText(path: string, text: string): Promise<void> { await this.writeFile(path, new TextEncoder().encode(text)); }
  public async createDirectory(path: string): Promise<void> {
    const { fs, parentId, name, resolved } = this.parent(path);
    if (fs.SearchPath(resolved).id >= 0) throw new Error(`Path already exists: ${path}`);
    fs.CreateDirectory(name, parentId);
  }
  public async deleteFile(path: string): Promise<void> {
    const { fs, parentId, name, resolved } = this.parent(path);
    const { inode } = this.entry(resolved, false);
    if ((inode.mode & 0o170000) === 0o040000) {
      for (const child of fs.read_dir(resolved)!) await this.deleteFile(`${resolved}/${child}`);
    }
    const result = fs.Unlink(parentId, name);
    if (result !== 0) throw new Error(`Unlink ${path} failed (errno ${-result}).`);
  }
  public async rename(oldPath: string, newPath: string): Promise<void> {
    const old = this.parent(oldPath);
    const next = this.parent(newPath);
    this.entry(old.resolved, false);
    if (old.resolved === next.resolved) return;
    if (next.resolved.startsWith(old.resolved + '/')) throw new Error('Cannot move a directory into itself.');
    const result = await old.fs.Rename(old.parentId, old.name, next.parentId, next.name);
    if (result !== 0) throw new Error(`Rename failed (errno ${-result}).`);
  }
  public async exists(path: string): Promise<boolean> {
    try { this.entry(path); return true; } catch { return false; }
  }
}

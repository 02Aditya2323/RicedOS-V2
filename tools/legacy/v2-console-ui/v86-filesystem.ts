// Internal v86 API: keep this adapter tied to v86 0.5.476+g9457e7a.
export interface Inode {
  size: number; mode: number; uid: number; gid: number;
  mtime: number; ctime: number; symlink: string;
  qid: { version: number };
}
export interface V86Filesystem {
  SearchPath(path: string): { id: number; parentid: number; name?: string };
  GetInode(id: number): Inode;
  read_dir(path: string): string[] | undefined;
  read_file(path: string): Promise<Uint8Array | null>;
  CreateBinaryFile(name: string, parentId: number, bytes: Uint8Array): Promise<number>;
  CreateDirectory(name: string, parentId: number): number;
  ChangeSize(id: number, size: number): Promise<void>;
  Write(id: number, offset: number, count: number, data: Uint8Array): Promise<void>;
  Rename(oldParent: number, oldName: string, newParent: number, newName: string): Promise<number>;
  Unlink(parent: number, name: string): number;
}

// Internal v86 surfaces used by RicedOS. Pinned to v86 0.5.476+g9457e7a (package.json).
// Everything that depends on these names lives in src/runtime/, nowhere else.

export const S_IFMT = 0o170000, S_IFDIR = 0o040000, S_IFREG = 0o100000, S_IFLNK = 0o120000;
/** Inode.status values in lib/filesystem.js */
export const STATUS_OK = 0, STATUS_ON_STORAGE = 2, STATUS_UNLINKED = 4;

export interface Inode {
  direntries: Map<string, number>;
  status: number;
  size: number;
  uid: number;
  gid: number;
  fid: number;
  ctime: number;
  atime: number;
  mtime: number;
  major: number;
  minor: number;
  qid: { type: number; version: number; path: number };
  nlinks: number;
  sha256sum: string;
  symlink: string;
  mode: number;
  mount_id: number;
  foreign_id: number;
  get_state(): unknown[];
  set_state(state: unknown[]): void;
}

export interface V86Filesystem {
  inodes: Inode[];
  inodedata: Record<number, Uint8Array>;
  qidcounter: { last_qidnumber: number };
  total_size: number;
  used_size: number;
  mounts: unknown[];
  SearchPath(path: string): { id: number; parentid: number; name?: string };
  Search(parentId: number, name: string): number;
  GetInode(id: number): Inode;
  CreateInode(): Inode;
  read_dir(path: string): string[] | undefined;
  read_file(path: string): Promise<Uint8Array | null>;
  CreateBinaryFile(name: string, parentId: number, bytes: Uint8Array): Promise<number>;
  CreateDirectory(name: string, parentId: number): number;
  CreateSymlink(name: string, parentId: number, target: string): number;
  ChangeSize(id: number, size: number): Promise<void>;
  Write(id: number, offset: number, count: number, data: Uint8Array | null): Promise<void>;
  Read(id: number, offset: number, count: number): Promise<Uint8Array | null>;
  Rename(oldParent: number, oldName: string, newParent: number, newName: string): Promise<number>;
  Unlink(parent: number, name: string): number;
  NotifyListeners(id: number, action: string, info?: unknown): void;
  link_under_dir(parentId: number, id: number, name: string): void;
  unlink_from_dir(parentId: number, name: string): void;
}

export interface V86Bus { send(name: string, value: unknown): void }
export interface VirtQueue { is_configured(): unknown; count_requests(): number }
export interface V86Emulator {
  fs9p: V86Filesystem;
  /** FetchNetworkAdapter instance; driven by src/runtime/net.ts. */
  network_adapter?: unknown;
  bus: V86Bus;
  v86?: { cpu?: { devices?: { virtio_console?: { virtio?: { queues?: VirtQueue[] } } } } };
  add_listener(event: string, listener: (value: any) => void): void;
  remove_listener(event: string, listener: (value: any) => void): void;
  run(): Promise<void>;
  stop(): Promise<void>;
  destroy(): Promise<void>;
  serial0_send(data: string): void;
  get_instruction_counter(): number;
  save_state(): Promise<ArrayBuffer>;
  restore_state(state: ArrayBuffer): Promise<void>;
  is_running(): boolean;
}

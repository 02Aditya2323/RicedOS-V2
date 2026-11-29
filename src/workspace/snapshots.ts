export interface WorkspaceSnapshot {
  id: string;
  name: string;
  path: string;
  created: number;
  size: number;
  archive: Blob;
}

const DATABASE = "RicedOSWorkspaceSnapshots";
const STORE = "snapshots";
const MAX_SNAPSHOTS = 12;
const MAX_ARCHIVE = 100 * 1024 * 1024;
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function access<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error);
    tx.onerror = () => reject(tx.error);
    tx.oncomplete = () => resolve(result);
  });
}
export async function listSnapshots(): Promise<WorkspaceSnapshot[]> {
  const records = await access<WorkspaceSnapshot[]>("readonly", (store) => store.getAll());
  return records.sort((a, b) => b.created - a.created);
}
export async function saveSnapshot(name: string, path: string, archive: Blob) {
  if (archive.size > MAX_ARCHIVE) throw new Error("Snapshots are limited to 100 MiB compressed. Download a backup instead.");
  const existing = await listSnapshots();
  if (existing.length >= MAX_SNAPSHOTS) throw new Error("Delete an older snapshot before creating another (limit: 12).");
  const snapshot: WorkspaceSnapshot = {
    id: crypto.randomUUID(), name, path, created: Date.now(), size: archive.size, archive,
  };
  await access<IDBValidKey>("readwrite", (store) => store.put(snapshot));
  return snapshot;
}
export const deleteSnapshot = (id: string) => access<undefined>("readwrite", (store) => store.delete(id));

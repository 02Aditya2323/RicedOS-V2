/** Browser-only media storage, separate from the Linux disk overlay. */
const DB_NAME = "WebLinuxMediaDB",
  STORE_NAME = "media_blobs";
let connection: Promise<IDBDatabase> | undefined;
function openMediaDB(): Promise<IDBDatabase> {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME))
        req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      resolve(db);
    };
    req.onerror = () => {
      connection = undefined;
      reject(req.error);
    };
  }));
}
async function mutate(key: string, blob?: Blob) {
  const db = await openMediaDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    blob ? store.put(blob, key) : store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () =>
      reject(tx.error || new Error("Media storage was interrupted."));
  });
}
export const saveMediaBlob = (key: string, blob: Blob) => mutate(key, blob);
export const deleteMediaBlob = (key: string) => mutate(key);
export async function getMediaBlob(key: string): Promise<Blob | null> {
  const db = await openMediaDB();
  return new Promise((resolve, reject) => {
    const req = db
      .transaction(STORE_NAME, "readonly")
      .objectStore(STORE_NAME)
      .get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
export function safeLocalStorageSet(key: string, value: string): void {
  if (value.startsWith("data:") || value.length > 50000) return;
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    console.warn("Cannot save preference:", key, e);
  }
}
export function safeLocalStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

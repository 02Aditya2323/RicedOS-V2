export interface EditorDraft {
  path: string;
  text: string;
  revision: string;
  updated: number;
}

const DATABASE = "RicedOSCodeDrafts";
const STORE = "drafts";
let opening: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  return opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "path" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error);
    tx.onerror = () => reject(tx.error);
    tx.oncomplete = () => resolve(result);
  });
}
export const readEditorDraft = (path: string) => transaction<EditorDraft | undefined>("readonly", (store) => store.get(path));
export const saveEditorDraft = (draft: EditorDraft) => transaction<IDBValidKey>("readwrite", (store) => store.put(draft));
export const deleteEditorDraft = (path: string) => transaction<undefined>("readwrite", (store) => store.delete(path));

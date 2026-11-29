export interface StorageReport {
  persistence: "granted" | "best-effort" | "unavailable";
  usage?: number;
  quota?: number;
}

// Persistence is a request to the browser, not a guarantee against manual site-data removal.
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  try {
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function readStorageReport(): Promise<StorageReport> {
  const storage = navigator.storage;
  if (!storage) return { persistence: "unavailable" };
  let persistence: StorageReport["persistence"] = "unavailable";
  try {
    if (storage.persisted)
      persistence = (await storage.persisted()) ? "granted" : "best-effort";
  } catch {
    // Some browser modes disable storage inspection.
  }
  try {
    const { usage, quota } = storage.estimate ? await storage.estimate() : {};
    return { persistence, usage, quota };
  } catch {
    return { persistence };
  }
}

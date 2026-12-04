import type { Database, SqlJsStatic } from "sql.js";

const DB_NAME = "RicedOSLocalAccount";
const STORE = "sqlite";
const KEY = "profile.db";
const ITERATIONS = 210_000;
let engine: Promise<SqlJsStatic> | undefined;
let storage: Promise<IDBDatabase> | undefined;

/** sql.js (SQLite compiled to WebAssembly), loaded once; also used by SQLite Studio. */
export async function sqlEngine(): Promise<SqlJsStatic> {
  return (engine ??= Promise.all([
    import("sql.js"),
    import("sql.js/dist/sql-wasm.wasm?url"),
  ]).then(([module, wasm]) =>
    module.default({ locateFile: () => wasm.default }),
  ));
}

function accountStorage(): Promise<IDBDatabase> {
  return (storage ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE))
        request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        storage = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      storage = undefined;
      reject(request.error ?? new Error("This browser blocked local storage (IndexedDB)."));
    };
  }));
}

/** The saved database as bytes. Older builds stored a Blob; both are read. */
async function storedDatabase(): Promise<Uint8Array | null> {
  const db = await accountStorage();
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STORE, "readonly")
      .objectStore(STORE)
      .get(KEY);
    request.onsuccess = () => {
      const value: unknown = request.result;
      if (value instanceof Blob) value.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject);
      else if (value instanceof ArrayBuffer) resolve(new Uint8Array(value));
      else if (ArrayBuffer.isView(value)) resolve(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      else resolve(null);
    };
    request.onerror = () => reject(request.error ?? new Error("Cannot read local sign-in data."));
  });
}

async function saveDatabase(data: Uint8Array): Promise<void> {
  const db = await accountStorage();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    // Plain bytes, not a Blob: WebKit (Safari, private windows especially) can refuse
    // to store Blobs in IndexedDB, while an ArrayBuffer works in every browser.
    tx.objectStore(STORE).put(new Uint8Array(data).buffer, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Cannot save local sign-in data."));
    tx.onabort = () =>
      reject(tx.error || new Error("Account storage was interrupted."));
  });
}

async function openDatabase(): Promise<Database> {
  const [SQL, saved] = await Promise.all([sqlEngine(), storedDatabase()]);
  const db = saved ? new SQL.Database(saved) : new SQL.Database();
  db.run(`CREATE TABLE IF NOT EXISTS local_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  return db;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function fromHex(value: string): Uint8Array {
  return Uint8Array.from(value.match(/.{2}/g) || [], (part) =>
    parseInt(part, 16),
  );
}

async function passwordHash(
  password: string,
  salt: Uint8Array,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new Uint8Array(salt),
      iterations: ITERATIONS,
    },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

export async function localProfileName(): Promise<string | null> {
  const db = await openDatabase();
  try {
    const result = db.exec("SELECT username FROM local_profile WHERE id = 1");
    return (result[0]?.values[0]?.[0] as string) || null;
  } finally {
    db.close();
  }
}

export async function createLocalProfile(
  username: string,
  password: string,
): Promise<void> {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{1,23}$/.test(username))
    throw new Error(
      "Username must be 2–24 letters, numbers, underscores, or hyphens, starting with a letter.",
    );
  if (password.length < 8)
    throw new Error("Use a password of at least 8 characters.");
  if (!crypto?.subtle)
    throw new Error(
      "Secure browser context is required to create a local profile.",
    );
  const db = await openDatabase();
  try {
    if (db.exec("SELECT id FROM local_profile WHERE id = 1")[0]?.values.length)
      throw new Error("A local profile already exists.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await passwordHash(password, salt);
    db.run(
      "INSERT INTO local_profile (id, username, salt, password_hash, created_at) VALUES (1, ?, ?, ?, ?)",
      [username, toHex(salt), hash, new Date().toISOString()],
    );
    await saveDatabase(db.export());
  } finally {
    db.close();
  }
}

export async function verifyLocalProfile(
  username: string,
  password: string,
): Promise<boolean> {
  const db = await openDatabase();
  try {
    const result = db.exec(
      "SELECT username, salt, password_hash FROM local_profile WHERE id = 1",
    );
    const row = result[0]?.values[0];
    if (!row || row[0] !== username) return false;
    const candidate = await passwordHash(password, fromHex(String(row[1])));
    const expected = String(row[2]);
    let difference = candidate.length ^ expected.length;
    for (
      let index = 0;
      index < Math.max(candidate.length, expected.length);
      index++
    )
      difference |=
        (candidate.charCodeAt(index) || 0) ^ (expected.charCodeAt(index) || 0);
    return difference === 0;
  } finally {
    db.close();
  }
}

export async function changeLocalPassword(
  current: string,
  replacement: string,
): Promise<void> {
  const username = await localProfileName();
  if (!username || !(await verifyLocalProfile(username, current)))
    throw new Error("Current password is incorrect.");
  if (replacement.length < 8)
    throw new Error("Use a new password of at least 8 characters.");
  const db = await openDatabase();
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    db.run(
      "UPDATE local_profile SET salt = ?, password_hash = ? WHERE id = 1",
      [toHex(salt), await passwordHash(replacement, salt)],
    );
    await saveDatabase(db.export());
  } finally {
    db.close();
  }
}

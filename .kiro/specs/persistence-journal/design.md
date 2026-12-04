# Design Document: Persistence Journal

## Overview

The base Debian tree never changes, so only the difference needs saving. The Journal
stores the full inode table (small) plus the bodies of files that changed. On boot it puts
the saved table back before the CPU starts and leaves each saved body in IndexedDB until
something opens it. A machine with gigabytes of installed packages therefore boots in the
same time as a fresh one.

## Architecture

```mermaid
graph TD
    CF[Change feed: structure / content ids] --> D{debounce 1.5 s, max 8 s}
    FP[3 s inode-table fingerprint] --> D
    PH[pagehide / tab hidden] --> FL[flush]
    D --> FL
    FL --> TX[("one IndexedDB transaction")]
    TX --> IS["store: meta - snapshot"]
    TX --> BS["store: data - bodies by inode id"]

    subgraph Boot
        R[restore] --> FSI[fs.inodes + qid counter + sizes]
        R --> LZ[on-storage inodes keyed journal:id]
    end
    LZ -- first open --> BS
```

### Key Design Decisions

1. **Whole inode table, changed bodies only.** The table is cheap to write; bodies are not.
   Skipping unchanged bodies by (size, mtime, version) keeps saves small.
2. **One transaction.** IndexedDB transactions across both stores give all-or-nothing
   saves without a write-ahead log of our own.
3. **Fingerprint for setattr.** v86 has no hook for 9p `setattr`. A 3 s hash of the table
   catches chmod/chown/truncate/utime without wrapping more internals.
4. **Lazy bodies use v86's own mechanism.** A journaled body is an "on storage" inode with
   key `journal:<id>`, exactly like a base file keyed by hash. The storage wrapper routes
   `journal:` keys to IndexedDB and hash keys to HTTP.
5. **The apt cache stays out.** The full apt cache lives in `/run` (tmpfs), so the
   journal does not save ~28 MB after every install.

## Components and Interfaces

### Journal (`src/runtime/journal.ts`)

```ts
restore(fs, baseHash): Promise<"restored" | "fresh">
body(key): Promise<Uint8Array>            // read a lazy body
start() / disable()
changed(kind: "structure" | "content", ids: number[])
flush(): Promise<void>
exportMachine(): Promise<Blob>
importMachine(file: Blob): Promise<{ files; bytes; exportedAt }>
```

Module functions: `deleteDatabase(name)`, `staleJournals(current)`.
Constants: `DB_PREFIX = "RicedOSRootfs-"`, `JOURNAL_KEY = "journal:"`,
`MACHINE_MAGIC = "RicedOS-machine"`, `FORMAT = 1`.

## Data Models

```ts
interface JournalStatus {     // shown in Settings → Storage
  restored: boolean; restoredAt: number; lastSavedAt: number;
  pending: boolean; savedBytes: number; files: number; error: string;
}
interface MachineHeader {
  magic: "RicedOS-machine"; version: 1; baseHash: string; exportedAt: number;
  snapshot: Snapshot;                       // inode table, format, baseHash
  bodies: [id: number, length: number][];   // body index, in file order
}
```

Machine file layout: `gzip( u32 LE header length | header JSON | bodies in index order )`; import also checks the total length and refuses a truncated file. Restore ignores a snapshot
whose `format` or `baseHash` differs and boots fresh.

## Correctness Properties

### Property 1: Saves are atomic

*For any* interruption during `flush()`, the stored state equals either the state before or the state after that flush.

**Validates: Requirements 2.1, 2.3**

### Property 2: Restore reproduces the tree

*For any* sequence of guest changes followed by a reload, every path, mode, owner and content equals its value before the reload.

**Validates: Requirements 3.1, 3.2, 4.1**

### Property 3: Restore cost does not grow with saved bodies

*For any* number of saved bodies, the restore reads no body until a file is opened.

**Validates: Requirements 4.2**

### Property 4: Export then import is identity

*For any* machine, importing its own export yields the same files and installed packages.

**Validates: Requirements 5.1, 5.2**

## Error Handling

- Quota errors and failed transactions are reported in `JournalStatus.error` and shown in
  Settings; the in-memory machine keeps running.
- A Machine_File with the wrong magic, format or base hash is refused before any write.

## Testing Strategy

`npm run test:browser` checks: reload restores the journal and files written by bash and
by the desktop survive; machine file export, import, reload, same files. Measured: reboot
with restored changes 6.1 s (lazy restore; was 6.3–7.0 s eager).

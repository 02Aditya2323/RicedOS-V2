# Design Document: Shared RootFS Bridge

## Overview

The desktop and Linux share one filesystem data structure. There is no sync protocol: the
bridge calls methods on v86's `fs9p`, the same object the kernel's 9p client talks to
through virtio-9p. The hard parts are keeping writes in place (so Linux's view of an inode
does not change under it), turning low-level link/unlink calls into folder paths for the
UI, and keeping the kernel's own mounts out of the 9p tree.

## Architecture

```mermaid
graph LR
    subgraph Main thread
        F[Files] --> LR[LinuxRuntime]
        C[Code / Git] --> LR
        V[Viewer / SQLite Studio] --> LR
    end
    subgraph Machine worker
        LR -- RPC --> H[MachineHost]
        H --> FS[RootFS fs.ts]
        FS --> P[(fs9p in-memory tree)]
        FS -- live-list / live-read --> AG[Agent client]
        P --> ST[storage.load_from_server + 160 MB LRU]
    end
    subgraph Linux
        K[kernel 9p client, cache=none] <--> P
        AG <--> A[ricedos-agent]
    end
    ST -- HTTP by hash --> SW[service worker cache] --> S[debian-9p/base/*.bin]
    P -. change hooks .-> FS -. files event .-> LR
```

### Key Design Decisions

1. **In-place writes.** Writes call `Write`/`ChangeSize` on the existing inode. Unlink and
   recreate (the earlier design) changed the inode under open guest handles and broke hard
   links.
2. **Change feed by wrapping, not polling.** v86's `NotifyListeners` was an empty stub in
   the pinned build, but it is called on create, write, delete and rename. Wrapping it with
   `link_under_dir` and `unlink_from_dir` gives exact events with no polling.
3. **Child → parent index.** v86 inodes do not know their parent path. The index is built
   from link/unlink calls so an event names the folder to refresh.
4. **Live mounts go to the agent.** `/proc` and friends hide the 9p tree in the guest, so
   reading the 9p copy would show stale or empty data.
5. **Copies from the LRU.** v86 writes into buffers it is given; sharing one would corrupt
   the cache.

## Components and Interfaces

### RootFS (`src/runtime/fs.ts`)

```ts
observe(onChange)                        // installs the change-feed hooks
pathOf(id): string | null                // inode id → path via the child → parent index
list(path): FileEntry[]
stat(path): FileEntry
read(path, limit = TRANSFER_LIMIT)       // ≤ 256 MiB
readText(path): { text, revision }       // ≤ TEXT_LIMIT (2 MiB)
readLink(path)
write(path, bytes, { exclusive?, mode? }) // in place when the file exists
writeText(path, text, revision)          // refuses on revision mismatch
mkdir, mkdirs, symlink, chmod, chown, rename, copy, remove
dirtyBytes()                             // in-memory bytes not yet journaled
```

Constants: `LIVE_MOUNTS`, `PROTECTED`, `TEXT_LIMIT`, `TRANSFER_LIMIT`.

### Change feed

Hooks installed after the journal restore and before the CPU starts. Desktop-originated
changes are marked so the hook does not repeat them. Events are posted as
`{ type: "files", kind: "structure" | "content", paths }`.

## Data Models

```ts
interface FileEntry {
  name: string; path: string; directory: boolean; symlink: boolean;
  size: number; modified: number; mode: string;
  virtual?: boolean;   // lives only in the running kernel (proc, sysfs, tmpfs): read-only
}
interface TextFile  { text: string; revision: string; path?: string; readOnly?: boolean }
```

## Correctness Properties

### Property 1: Write keeps identity

*For any* existing file, after `writeFile` the inode id, mode, uid, gid and link count are unchanged and the content equals the new bytes.

**Validates: Requirements 1.2**

### Property 2: Desktop writes are visible to Linux at once

*For any* bytes written by the desktop, `cat` in the guest returns the same bytes on its next read.

**Validates: Requirements 1.4**

### Property 3: Stale saves are refused

*For any* file changed after an editor loaded it, `writeText` with the old revision fails and the file content is unchanged.

**Validates: Requirements 2.2, 2.3**

### Property 4: Every guest change reaches its folder

*For any* create, delete or rename by the guest outside a Live_Mount, a `files` event names the parent folder within the throttle window.

**Validates: Requirements 3.1, 3.2, 3.3**

### Property 5: Live mounts are read-only from the desktop

*For any* path under `/dev`, `/proc`, `/sys`, `/run`, `/tmp`, a desktop write fails and a read is served by the agent.

**Validates: Requirements 4.1, 4.2**

## Error Handling

Errors carry the POSIX meaning (`ENOENT`, `EEXIST`, `ENOTEMPTY`, `EACCES`, `ELOOP`) as text the UI shows unchanged. A refused save returns a conflict error the editor recognises.

## Testing Strategy

`npm run test:browser` checks: a file written by the desktop runs in Python in the guest;
the editor refuses to overwrite a file changed by bash; Files refreshes live when bash
creates a folder; `/proc/version` and `/proc` listing through the agent; tar.gz round trip.
Lazy loading measured: 24 files / 5.3 MB of 493 MB fetched before the desktop is ready.

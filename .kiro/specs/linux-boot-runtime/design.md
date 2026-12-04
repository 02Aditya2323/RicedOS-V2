# Design Document: Linux Boot Runtime

## Overview

The Linux Boot Runtime boots a real Linux kernel and a Debian i386 userspace inside the
browser, on v86 (an x86 PC emulator with an x86 → WebAssembly JIT). It runs in a
dedicated module worker so that the desktop's rendering and the guest's CPU never block
each other. It verifies every boot asset before use, mounts Debian over virtio-9p from a
tree held in JavaScript memory, and reports Linux as running only when the in-guest agent
says HELLO.

This spec was written design-first: the architecture (9p root in JS memory, worker
isolation, native agent on the boot path) was fixed by the plan in
`Rise OS Final Architecture and Execution Plan (v86).md`, and the requirements were
derived from it.

## Architecture

```mermaid
sequenceDiagram
    participant D as Desktop (main thread)
    participant R as LinuxRuntime.ts
    participant W as Machine worker (worker.ts)
    participant M as Machine (machine.ts)
    participant V as v86
    participant L as Linux guest

    D->>R: initBase()
    R->>R: navigator.locks.request("ricedos-rootfs-owner")
    R->>W: new Worker(worker.ts)
    W->>M: boot(options)
    M->>M: fetch boot-manifest.json, verify size + SHA-256 + bzImage header
    M->>M: fetch fs.json (tree + metadata of the Debian root)
    M->>V: new V86({ autostart: false, filesystem, bzimage, initrd })
    V-->>M: emulator-loaded
    M->>M: fastYield (MessageChannel), apply journal, inject guest files, hook change feed
    M->>V: run()
    V->>L: kernel → initrd /init → mount 9p → switch_root /sbin/rise-init
    L->>L: rise-init starts ricedos-agent; agent sets up system by syscalls
    L-->>M: HELLO (virtio-console port 1)
    M-->>W: phase = running
    W-->>R: state { phase: "running", timings }
    R-->>D: Linux ready
```

### Key Design Decisions

1. **Worker isolation.** v86 runs in its own module worker. Moving it off the main thread
   took boot from 25–50 s to ~25 s before any other optimisation.
2. **9p root in JS memory, not an ext2 disk.** The desktop reads and writes the same
   `fs9p` structure the kernel mounts. An ext2 `hda` would hide file contents from the
   desktop (the rejected "Mode B" of the plan).
3. **Reuse the kernel's embedded BusyBox.** The generated initrd contains only a new
   `/init`. It copies BusyBox and its uClibc once into `/usr/lib/ricedos/` and
   `switch_root`s into Debian. Changing the kernel means re-validating this.
4. **Native C agent on the critical path.** Setup by syscalls and ioctls instead of a
   shell script; Python starts only after HELLO. This took boot to ~8–9 s.
5. **`autostart: false`.** The journal, guest files and change feed are applied before the
   CPU executes a single instruction, so Linux never sees a half-restored tree.
6. **Fast yield.** v86's yield path is switched to a same-thread `MessageChannel`, which
   avoids the 4 ms clamp of `setTimeout`.

## Components and Interfaces

### LinuxRuntime (`src/LinuxRuntime.ts`)

Singleton client of the worker. Exposes the API every app uses: file operations, terminal
sessions, requests, previews, diagnostics. Holds the Web Lock for the lifetime of the tab.

### MachineHost (`src/runtime/host.ts`)

Dispatches `{ type: "call", method, args }` messages to the machine and posts
`{ type: "result" }` back. Owns terminal keys and forwards TTY bytes as transferred
`Uint8Array`s.

### Machine (`src/runtime/machine.ts`)

- `boot(options: BootOptions)`: asset verification, v86 construction, journal restore,
  guest file injection, CPU start.
- Phases: `idle → loading → booting → running | error`.
- `BOOT_TIMEOUT = 180_000` ms: a guest that never says HELLO becomes `error` with the
  boot log attached.
- Emits `status`, `network`, `bootlog`, `agent-restart`, `guest-event`.

### Boot manifest (`public/boot-manifest.json`)

One entry per asset: path, size, SHA-256. Written by `npm run assets:prepare`, checked by
`npm run assets:check` and at runtime.

### Guest init (`src/guest/rise-init`)

PID 1 in Debian. Starts the native agent (or `agent.py` as a full fallback) and keeps a
root rescue shell on `ttyS0`.

## Data Models

```ts
interface BootOptions { memoryMB: number; network: NetworkConfig }   // 256–1024 MiB
interface Diagnostics {
  phase: Phase; status: string; error: string;
  timings: Record<string, number>;            // per boot stage, ms
  bootAssetBytes: number; memoryMB: number; bootedAt: number;
  fetches: { count; bytes; totalMs; beforeReady; cacheHits; unique };
  journal: JournalStatus & { name: string };
  network: NetStatus; sessions: number; ninePReads: number;
}
```

## Correctness Properties

### Property 1: Unverified assets never boot

*For any* boot asset whose size or SHA-256 differs from `boot-manifest.json`, or any
kernel whose bytes lack the Linux boot header, `boot()` must end in phase `error` without
constructing v86.

**Validates: Requirements 1.1, 1.2, 1.3**

### Property 2: Running means the agent answered

*For any* boot, the phase becomes `running` only after a HELLO frame is received, and
never before.

**Validates: Requirements 3.1, 3.2**

### Property 3: The guest never sees a partial tree

*For any* saved journal, every restored inode and every injected guest file is present in
`fs9p` before the first guest instruction runs.

**Validates: Requirements 2.2, 2.3**

### Property 4: One machine per origin

*For any* two tabs of the same origin, at most one holds `ricedos-rootfs-owner` and runs
a machine.

**Validates: Requirements 4.1, 4.2**

## Error Handling

| Failure | Behaviour |
| --- | --- |
| Asset fetch fails or mismatches | Phase `error`, message names the asset and the expected vs actual size/hash |
| No HELLO within 180 s | Phase `error`, boot log kept for the boot screen |
| Agent restarts (new pid in HELLO) | Open sessions end; desktop shows a notification |
| Second tab | Lock not granted; that tab shows "open in one tab at a time" |

## Testing Strategy

- `npm run test:guest`: boots the real VM in Node, waits for HELLO, runs 13 checks.
- `npm run test:browser` / `test:production`: full desktop boot in headless Brave/Chromium.
- `npm run bench:boot -- prod 3`: time to agent, fetch counts, cache hits. Results go to
  `TEST_RESULTS.md` (9.8 s first visit, 6.1 s with saved changes, Apple Silicon).

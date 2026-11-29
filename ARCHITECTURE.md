# RicedOS v2: implemented architecture

This is the architecture as built. The original plan is in
[Rise OS Final Architecture and Execution Plan (v86).md](<Rise OS Final Architecture and Execution Plan (v86).md>);
section 7 below maps each item of its validation list to what was measured.

## 1. Overview

```text
MAIN THREAD                                      MACHINE WORKER (src/runtime/worker.ts)
┌──────────────────────────────────────┐        ┌───────────────────────────────────────────────┐
│ RicedOS desktop (React)              │        │ MachineHost (host.ts)                         │
│  windows · dock · launcher · Files   │  RPC   │  ├─ Machine (machine.ts)                      │
│  Code · Notes · Monitor · Settings   │◄──────►│  │   v86: x86 PC, x86 → wasm JIT, 512 MiB    │
│                                      │ post-  │  │   ├─ Linux 6.8.12 (Buildroot bzImage)     │
│ LinuxRuntime.ts  (same API as the    │ Message│  │   ├─ virtio-9p ─► RootFS (fs.ts) ◄─ desktop│
│  CheerpX-era RicedOS)                │        │  │   ├─ virtio-console port 1 ─► AgentClient │
│  · mirrored state for sync getters   │        │  │   ├─ ttyS0 ─► boot log + rescue console    │
│  · xterm.js views ◄── tty bytes ─────┼────────┼──┤   └─ virtio-net (optional) ─► fetch / Wisp│
│  · Web Lock (one tab)                │        │  ├─ Journal (journal.ts) ─► IndexedDB         │
└──────────────────────────────────────┘        │  └─ tar.ts (backups, snapshots, restore)     │
                                                └───────────────────────────────────────────────┘
INSIDE LINUX (src/guest/, written into the root before each boot)
  /sbin/rise-init          PID 1: starts the agent, keeps a root shell on ttyS0
  ricedos-agent (C)        system setup by syscalls, PTY sessions, HELLO, request forwarding
  agent.py --helper        JSON requests: processes, signals, Git, sysinfo, exec, live /proc reads
  sudo (C, setuid)         passwordless sudo for the single user
  ricefetch, profile.d     shell niceties (bash builtins only)
```

Linux owns processes, users and permissions. JavaScript owns every pixel. The two
share one filesystem data structure.

## 2. Boot chain

1. `LinuxRuntime.initBase()` takes the `ricedos-rootfs-owner` Web Lock, then starts the
   worker.
2. The worker fetches `boot-manifest.json` and verifies kernel, BIOS, VGA BIOS, v86
   WASM and initrd by size and SHA-256, plus the bzImage header. An HTML page served
   with HTTP 200 cannot pass.
3. `fs.json` (directory tree and metadata of the 493 MB Debian root) loads; its SHA-256
   names the persistence database.
4. v86 is constructed with `autostart: false`. After `emulator-loaded`:
   - the yield path is switched to a same-thread `MessageChannel` (`fastYield`),
   - the saved journal is applied to the in-memory tree,
   - guest files from `src/guest/files.json` are written into the tree,
   - the change feed is hooked, then the CPU starts.
5. Kernel → initrd `/init` (BusyBox from the kernel's embedded initramfs): mount 9p
   (`cache=none`), copy BusyBox + its uClibc once into `/usr/lib/ricedos/`,
   `switch_root` to `/sbin/rise-init`.
6. `rise-init` starts the native agent and a root shell on the serial line. The agent
   mounts `/run`, `/tmp`, `/dev/pts`, `/dev/shm`, sets the hostname, fixes accounts and
   home ownership, links missing tools to BusyBox, and only then says HELLO. All of this
   uses direct syscalls: each fork+exec costs 100–400 ms on the emulated CPU.
7. HELLO marks Linux as running. The Python request helper starts in the background.

## 3. Shared filesystem (RootFS)

`src/runtime/fs.ts` works directly on v86's `fs9p`, the same structure the kernel
mounts. List, stat, read, write (in-place, so inode, permissions, hard links and open
guest handles are kept), mkdir, symlink, chmod, chown, rename, recursive copy and
delete, with Unix symlink resolution (40-link limit). Editor saves check a SHA-256
revision and refuse to overwrite a file changed elsewhere.

- **Change feed.** `link_under_dir` / `unlink_from_dir` / `NotifyListeners("write")`
  are wrapped. This keeps an exact child → parent index, so a change made by Linux maps
  to real folder paths. Events are throttled to about one per second and reach Files,
  Code and Git as the `files` event. Changes made by the desktop are reported
  immediately and not twice.
- **Live kernel folders.** `/dev`, `/proc`, `/sys`, `/run`, `/tmp` are kernel or tmpfs
  mounts that hide the 9p tree. The bridge refuses them, and the runtime routes reads
  to the agent (`live-list`, `live-read`), read-only.
- **Base file cache.** Base files arrive over HTTP by content hash. v86 drops a file's
  bytes when the guest closes it, so a 160 MB LRU of bodies sits in front of
  `load_from_server`. It hands out copies, because v86 may write into its buffer. This
  removed ~600 repeated downloads per boot.

## 4. Persistence (journal.ts)

- One IndexedDB database per base image: `RicedOSRootfs-<sha256(fs.json)[0:16]>`.
  Inode ids come from the order of `fs.json`, so a rebuilt image gets a fresh journal,
  and the old one stays listed in Settings for deletion.
- Each save writes the whole inode table (`Inode.get_state()`, locks cleared) plus the
  bodies of changed files only: files with in-memory data that are not
  `STATUS_ON_STORAGE`. Bodies are skipped when their size, mtime and version are
  unchanged. Everything goes in **one transaction** across both stores, so a killed tab
  leaves the old or the new state, never a mix.
- Triggers: the change feed (debounced 1.5 s, at most 8 s), plus a 3 s fingerprint of
  the inode table. The fingerprint catches 9p `setattr` (chmod, chown, truncate, utime),
  which has no v86 hook. The desktop also flushes on `pagehide` and when the tab is
  hidden.
- Restore runs before the CPU starts and replaces `fs.inodes`, `inodedata`, the qid
  counter and sizes. "Reset Linux" deletes the database and reloads.

## 5. Guest agent and terminals

Transport: virtio-console port 1. v86 announces every port as a console port, so the
guest sees the TTY `/dev/hvc1`, switched to raw mode. Frames are
`<type u8><channel u32><length u32><payload>` in both directions.

- **Flow control.** v86 drops host→guest bytes when no guest receive buffer is free,
  and truncates to one 4 KiB buffer. The host sends at most one ≤4 KiB chunk per free
  buffer (`virtio.queues[4].count_requests()`) and retries every 4 ms.
- **Handshake.** The host sends `SYNC` until it sees `HELLO`, and resyncs on the HELLO
  signature in case early probes were echoed before raw mode. A restart is detected by
  a new agent pid; it ends open sessions, and the desktop tells the user.
- **Sessions** (`OPEN` / `DATA` / `RESIZE` / `CLOSE`). `forkpty` as `user`, with
  initgroups and a clean environment, running `bash --login` or a given argv. Resize
  uses `TIOCSWINSZ` plus `SIGWINCH`. Close sends SIGHUP to every process in the
  session, then SIGKILL after 2 s. A 64 KiB scrollback ring per session supports
  `ATTACH`.
- **Requests.** Forwarded verbatim to `agent.py --helper` over pipes. Each runs on its
  own thread, so a slow `git status` never blocks typing. If the helper dies, pending
  requests get an error and it restarts.
- **Fallback.** If the native binary is missing, `rise-init` runs `agent.py` as a full
  agent: same protocol, slower start.

The main thread receives terminal bytes as transferred `Uint8Array`s and writes them to
xterm.js (WebGL renderer when available). `convertEol` is off: output comes from a real
PTY.

## 6. Threading and performance

The emulator runs in a dedicated module worker. The desktop's blur, video and React
rendering no longer slow Linux down, and a busy guest no longer stalls the UI.

| Change | Effect on boot to agent (headless Brave) |
| --- | --- |
| Emulator on the main thread, Python agent | 25–50 s |
| Worker | ~25 s |
| Base-file LRU (720 → 107 fetches) | ~21 s |
| Setup by syscalls instead of a shell script; `python3 -S -E` | ~20 s |
| Native C agent on the critical path | **~8–9 s** |

CPU utilisation for the Monitor and top bar is the emulated instruction rate relative
to the rate seen while booting. Disk activity is time spent serving 9p reads.

## 7. Plan validation list: status

| # | Component (plan §12) | Result |
| --- | --- | --- |
| 1 | Debian i386 on a 9p root | Boots Linux 6.8.12 + Debian 10.13; bash, Python 3.7, GCC 8, vim, node |
| 2 | Lazy loading | 24 files / 5.3 MB of 493 MB fetched before the desktop is ready |
| 3 | Bridge calls | All operations verified both ways in `test:browser` |
| 4 | No guest caching | `cache=none`; JS writes are visible to `cat` immediately |
| 5 | Change hook | Implemented with exact parent paths; drives the UI and the journal |
| 6 | Persistence | Atomic journal; restore verified across reloads |
| 7 | Terminal channel | Real PTYs over virtio-console; resize; 2.3 MB output; 200 KiB paste |
| 8 | Control channel | Same agent: processes, signals, sysinfo, Git, exec, live /proc |
| 9 | Speed | See TEST_RESULTS.md |
| 10 | Memory | Guest RAM selectable (256–1024 MiB). A one-hour soak test has not been run |
| 11 | Mode B fallback | Not needed |

## 8. Pinned internals

Everything that depends on v86 internals is in `src/runtime/` and typed in
`v86-internals.ts`, pinned to v86 `0.5.476+g9457e7a`: `fs9p` fields and methods,
`Inode.get_state/set_state`, `storage.load_from_server`,
`v86.yield/yield_callback/unregister_yield`, and the virtio-console queues.
Re-validate these after upgrading v86 (`npm run test:guest && npm run test:browser`).

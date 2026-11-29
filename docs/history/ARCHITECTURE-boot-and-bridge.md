# Implemented architecture: boot and bridge

```
React tiling console + xterm.js       RiseFS
             │                        │ direct calls
     serial UART 0                    │
             │                        ▼
     v86 x86 PC emulator ─── virtio-9p / fs9p
             │                        │
      Linux 6.8.12                     │ lazy per-file HTTP reads
             │                        ▼
      Debian 10 i386 root        public/debian-9p/base/
```

The root is mounted from `host9p` with `trans=virtio,version=9p2000.L,cache=none`. Debian and the frontend access one JS-owned file tree. There is no ext2 disk attached at runtime; the supplied disk is an offline input to the conversion tool.

v86 is pinned to npm `0.5.476` (build `0.5.476+g9457e7a`), with matching WASM. Internal APIs are isolated behind `src/v86-filesystem.ts` and `RiseFS`. Pinning matters because these APIs are not a stable compatibility contract.

## Boot

The kernel has an embedded Buildroot initramfs. A 1 KiB generated newc archive overrides its `/init`, mounts Debian over 9p, moves Linux's virtual mounts, and uses BusyBox `switch_root`. Debian's custom PID 1 mounts tmpfs/devpts and runs an interactive controlling-terminal Bash session. It restarts the shell after exit.

The runtime checks SHA-256 and kernel headers before constructing v86. It starts the CPU only after `emulator-loaded`. The shell's marker changes readiness to `ready`; a constructor return or `emulator-ready` is not treated as a booted Linux system.

## Console

One emulator, one serial console, one serial output listener. Views register before initialization and receive every output byte, with replay for new panes. Closing a pane disposes its xterm input listener and terminal. Input uses the focused xterm view. Split panes mirror the same shell and are labeled accordingly. Independent PTYs and terminal resize signaling remain follow-up work.

## Files

The complete directory metadata is fetched once; bodies are hash-addressed and lazy. Bridge overwrites preserve inode identity and update metadata. Paths resolve Unix symlinks with a loop limit. Root listings expose `/dev`, `/proc`, and `/sys` as virtual placeholders; access below them requires a later control channel.

Linux owns permissions and process execution. The direct JS bridge is host-level access and is not an authenticated Unix user boundary.

## Current limits

No persistent journal or automatic VM resume, no configured external network adapter, no independent terminal sessions, and no migration of a complete graphical desktop/file manager yet. The current frontend is the existing React tiling console. The original execution plan remains the roadmap for those later milestones.

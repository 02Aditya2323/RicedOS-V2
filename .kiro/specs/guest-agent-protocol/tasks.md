# Implementation Plan: Guest Agent Protocol

## Overview

First a Python agent proved the protocol; then the native C agent replaced it on the
critical path, and TCP channels and events were added to the C agent only.

## Tasks

- [x] 1. Framing and handshake
  - [x] 1.1 Frame codec in `src/runtime/agent.ts` (`FRAME`, 9-byte header) and `agent.py`
    - _Requirements: 1.1, 1.2_
  - [x] 1.2 SYNC until HELLO; resync on HELLO signature; restart detection by pid
    - _Requirements: 1.1, 1.3, 1.4_

- [x] 2. Flow control
  - [x] 2.1 One ≤4 KiB chunk per free buffer via `virtio.queues[4].count_requests()`, 4 ms retry
    - Typed in `v86-internals.ts` (`VirtQueue`)
    - _Requirements: 2.1, 2.2_

- [x] 3. Sessions in the Python agent (first version)
  - [x] 3.1 OPEN/DATA/RESIZE/CLOSE with PTYs, job control, scrollback + ATTACH
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 4. Native agent (`src/guest/agent.c`)
  - [x] 4.1 System setup by syscalls: mounts, hostname, accounts, home ownership, `lo`/`eth0` ioctls, BusyBox links
    - _Requirements: 1.2_
  - [x] 4.2 Port sessions to C with `forkpty`, initgroups, clean env; SIGHUP then SIGKILL after 2 s
    - _Requirements: 3.1, 3.5_
  - [x] 4.3 Forward REQUEST to `agent.py --helper` over pipes, one thread per request; restart on exit
    - _Requirements: 4.1, 4.2, 4.4_
  - [x] 4.4 Keep `agent.py` as full fallback in `rise-init`
    - _Requirements: 7.1_
  - [x] 4.5 Build inside the VM with `npm run guest:build`; ship `agent.b64`

- [x] 5. Helper operations
  - [x] 5.1 `live-list`, `live-read` (2 MiB cap), `processes`, `process-signal`, `sysinfo`, `exec`, `net-up`, `sync`, `git-*`
    - _Requirements: 4.3_

- [x] 6. TCP channels
  - [x] 6.1 CONNECT (9): dial 127.0.0.1 then ::1; relay; immediate refusal
    - _Requirements: 5.1, 5.2, 5.3_

- [x] 7. Events
  - [x] 7.1 2 s `/proc/net/tcp{,6}` scan; `ports` EVENT on change with owning process
    - _Requirements: 6.1_
  - [x] 7.2 Desktop socket `/run/ricedos/desktop.sock`; `cli` EVENT with uid; REPLY (10) back to the CLI
    - _Requirements: 6.2, 6.3_

- [x] 8. Checkpoint
  - `npm run test:guest`: all 13 checks pass against the real VM

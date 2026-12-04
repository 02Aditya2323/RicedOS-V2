# Implementation Plan: Linux Boot Runtime

## Overview

Boot Linux 6.8.12 + Debian 10 i386 in a worker, from verified assets, and report ready on
the agent's HELLO. Order follows the plan's build stages: assets, worker, boot chain,
native agent, then performance.

## Tasks

- [x] 1. Verified boot assets
  - [x] 1.1 Write `tools/prepare-assets.mjs` to download kernel, BIOS, VGA BIOS, v86 WASM and build the initrd
    - Record size and SHA-256 of each in `public/boot-manifest.json`
    - Add `--check` mode (`npm run assets:check`)
    - _Requirements: 1.4_
  - [x] 1.2 Verify each asset at runtime in `machine.ts` before constructing v86
    - Compare length and SHA-256; check the bzImage boot header
    - Fail with Phase `error` naming the asset
    - _Requirements: 1.1, 1.2, 1.3_

- [x] 2. Machine worker
  - [x] 2.1 Create `src/runtime/worker.ts` and `host.ts` with typed messages in `protocol.ts`
    - RPC `call`/`result`, TTY messages, `state`, `bootlog` batching (50 ms)
    - _Requirements: 2.1_
  - [x] 2.2 Construct v86 with `autostart: false`; on `emulator-loaded` install fast yield
    - _Requirements: 2.2, 2.4_
  - [x] 2.3 Memory option 256–1024 MiB from Settings
    - _Requirements: 2.5_

- [x] 3. Boot chain into Debian
  - [x] 3.1 Generate the initrd `/init` overlay (`tools/build-initrd.py`)
    - Mount host9p with `cache=none`; copy BusyBox + uClibc once to `/usr/lib/ricedos/`; `switch_root`
    - _Requirements: 3.4_
  - [x] 3.2 Write `src/guest/rise-init` as PID 1 with a root rescue shell on ttyS0
    - Fall back to `agent.py` when the native agent is missing
    - _Requirements: 3.6_
  - [x] 3.3 Inject Guest_Files from `src/guest/files.json` before the CPU starts
    - _Requirements: 2.3_

- [x] 4. Readiness and failure
  - [x] 4.1 Set Phase `running` only on HELLO; resync on the HELLO signature
    - _Requirements: 3.1, 3.2_
  - [x] 4.2 180 s boot timeout with the boot log kept
    - _Requirements: 3.3_
  - [x] 4.3 Detect agent restart by pid; end sessions; notify the desktop
    - _Requirements: 3.7_

- [x] 5. Single owner
  - [x] 5.1 Request Web Lock `ricedos-rootfs-owner` in `LinuxRuntime.initBase()` before starting the worker
    - _Requirements: 4.1, 4.2_

- [x] 6. Boot performance
  - [x] 6.1 Native C agent does setup by syscalls before HELLO
    - _Requirements: 3.5_
  - [x] 6.2 160 MB base-file LRU in front of `load_from_server` (720 → 107 fetches)
  - [x] 6.3 Diagnostics: timings, fetch counts, cache hits; Settings → Machine page
    - _Requirements: 5.1, 5.2_
  - [x] 6.4 `tools/bench-boot.mjs`; record results in `TEST_RESULTS.md`
    - _Requirements: 5.3_

- [x] 7. Checkpoint: boot verified
  - `npm run test:guest` and `npm run test:browser` pass; cold boot 9.8 s, warm 6.1 s recorded

- [ ]* 8. One-hour memory soak test
  - Run the desktop for one hour with a terminal workload; record guest and tab memory
  - Listed as "not yet measured" in `TEST_RESULTS.md`

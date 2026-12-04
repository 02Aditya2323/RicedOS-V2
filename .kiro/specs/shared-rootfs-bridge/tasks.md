# Implementation Plan: Shared RootFS Bridge

## Overview

Build the bridge on `fs9p`, then the change feed, then the guards (revision, live mounts,
protected paths), then base-file loading performance.

## Tasks

- [x] 1. Core operations
  - [x] 1.1 Implement list, stat, read, readText with limits in `src/runtime/fs.ts`
    - `TEXT_LIMIT` 2 MiB, `TRANSFER_LIMIT` 256 MiB
    - _Requirements: 1.1, 1.5_
  - [x] 1.2 Implement in-place `write`, mkdir, symlink, chmod, chown, rename, recursive copy and delete
    - Replace the earlier unlink-and-recreate write
    - _Requirements: 1.1, 1.2_
  - [x] 1.3 Symlink resolution with a 40-link limit
    - _Requirements: 1.3_
  - [x] 1.4 Mount the 9p root with `cache=none` in the initrd
    - _Requirements: 1.4_

- [x] 2. Revision-checked saves
  - [x] 2.1 Return SHA-256 revision from `readText`; check it in `writeText`
    - _Requirements: 2.1, 2.2_
  - [x] 2.2 Show the conflict in the editor instead of overwriting
    - _Requirements: 2.3_

- [x] 3. Change feed
  - [x] 3.1 Wrap `link_under_dir`, `unlink_from_dir`, `NotifyListeners("write")`
    - _Requirements: 3.1_
  - [x] 3.2 Child → parent index for exact folder paths
    - _Requirements: 3.2_
  - [x] 3.3 Throttle guest events (~1/s); report desktop changes once, immediately
    - _Requirements: 3.3, 3.4_
  - [x] 3.4 Drive Files, Code explorer and Git panel from the `files` event
    - _Requirements: 3.3_

- [x] 4. Guards
  - [x] 4.1 Refuse writes under `LIVE_MOUNTS`; route reads to agent `live-list` / `live-read`
    - _Requirements: 4.1, 4.2_
  - [x] 4.2 Refuse delete/rename of `PROTECTED` paths
    - _Requirements: 5.1_

- [x] 5. Base file loading
  - [x] 5.1 160 MB LRU of base bodies in front of `load_from_server`, handing out copies
    - Removed ~600 repeated downloads per boot
    - _Requirements: 6.2, 6.3_
  - [x] 5.2 Service worker caches `debian-9p/base/*` by name
    - _Requirements: 6.1, 6.4_

- [x] 6. Checkpoint
  - `npm run test:browser` bridge checks pass in dev and production builds

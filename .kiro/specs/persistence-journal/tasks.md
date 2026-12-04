# Implementation Plan: Persistence Journal

## Overview

Save the inode table and changed bodies atomically, restore lazily before the CPU starts,
then add machine files.

## Tasks

- [x] 1. Storage layout
  - [x] 1.1 Name the database `RicedOSRootfs-<sha256(fs.json)[0:16]>`; `meta` (snapshot) and `data` (bodies) stores
    - _Requirements: 1.1, 1.2_
  - [x] 1.2 List and delete stale databases in Settings → Storage (`staleJournals`, `deleteDatabase`)
    - _Requirements: 1.3_

- [x] 2. Atomic save
  - [x] 2.1 `flush()` writes the inode table (locks cleared) and changed bodies in one transaction
    - _Requirements: 2.1_
  - [x] 2.2 Skip bodies with unchanged size, mtime and version
    - _Requirements: 2.2_

- [x] 3. Triggers
  - [x] 3.1 Debounce change-feed saves (1.5 s, at most 8 s)
    - _Requirements: 3.1_
  - [x] 3.2 3 s inode-table fingerprint for setattr changes
    - _Requirements: 3.2_
  - [x] 3.3 Flush on `pagehide` and `visibilitychange` to hidden
    - _Requirements: 3.3_

- [x] 4. Lazy restore
  - [x] 4.1 Restore inodes, qid counter and sizes before the CPU starts
    - _Requirements: 4.1_
  - [x] 4.2 Saved bodies become on-storage inodes keyed `journal:<id>`; storage wrapper reads them on open
    - _Requirements: 4.2, 4.3_
  - [x] 4.3 Keep the full apt cache in `/run` so installs do not journal ~28 MB
  - [x] 4.4 Measure: warm boot 6.1 s (was 6.3–7.0 s); record in `TEST_RESULTS.md`

- [x] 5. Machine files
  - [x] 5.1 `exportMachine()` → gzip `.ricedos` with header and body index
    - _Requirements: 5.1_
  - [x] 5.2 `importMachine()` checks magic, format and base hash; replaces state in one transaction; reload
    - _Requirements: 5.2, 5.3_
  - [x] 5.3 Reset Linux deletes the database and reloads
    - _Requirements: 5.4_

- [x] 6. Checkpoint
  - `npm run test:browser`: reload restore and machine file round trip pass

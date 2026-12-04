# Requirements Document

## Introduction

This document specifies the Persistence Journal: how every change to Linux (files the
user writes, packages apt installs, permissions, deletions) survives a reload, and how a
whole machine moves to another browser as one file. All storage is client-side in
IndexedDB. Nothing is uploaded.

## Glossary

- **Journal**: the class in `src/runtime/journal.ts` that saves and restores the tree.
- **Base_Image**: the Debian tree described by `fs.json`; identified by `sha256(fs.json)`.
- **Inode_Table**: the full list of inode states from `Inode.get_state()`.
- **Changed_Body**: the bytes of a file held in memory that are not `STATUS_ON_STORAGE`.
- **Lazy_Inode**: a restored inode whose body stays in IndexedDB under the key `journal:<id>` until opened.
- **Machine_File**: a gzip `.ricedos` export of the whole Journal (header with the Inode_Table and body index, then bodies).

## Requirements

### Requirement 1: One database per base image

**User Story:** As a user, I want my saved Linux tied to the image it came from, so that a new image never loads a mismatched tree.

#### Acceptance Criteria

1. THE Journal SHALL store state in an IndexedDB database named `RicedOSRootfs-<first 16 hex of sha256(fs.json)>`.
2. WHEN the Base_Image changes, THE Journal SHALL start a fresh database.
3. THE desktop SHALL list databases of older Base_Images in Settings so the user can delete them.

### Requirement 2: Atomic saves

**User Story:** As a user, I want a crash or a closed tab to never corrupt my machine, so that I can always boot again.

#### Acceptance Criteria

1. WHEN the Journal saves, THE Journal SHALL write the Inode_Table and all Changed_Bodies in one IndexedDB transaction across both stores.
2. THE Journal SHALL skip a body whose size, mtime and version are unchanged since the last save.
3. IF the tab is killed during a save, THEN THE next boot SHALL see either the complete old state or the complete new state.

### Requirement 3: Save triggers

**User Story:** As a user, I want changes saved without pressing anything, so that a reload never loses work.

#### Acceptance Criteria

1. WHEN the change feed reports a change, THE Journal SHALL save after a 1.5 s debounce and no later than 8 s after the first pending change.
2. THE Journal SHALL fingerprint the Inode_Table every 3 s to catch 9p `setattr` changes (chmod, chown, truncate, utime) that have no v86 hook.
3. WHEN the page fires `pagehide` or the tab becomes hidden, THE desktop SHALL flush the Journal.

### Requirement 4: Lazy restore

**User Story:** As a user, I want boot to stay fast after I install many packages, so that a used machine boots like a new one.

#### Acceptance Criteria

1. THE Journal SHALL restore before the CPU starts, replacing `fs.inodes`, the qid counter and sizes.
2. WHEN the Journal restores a saved file, THE Journal SHALL make it a Lazy_Inode and read its body only when Linux or the desktop opens it.
3. THE storage wrapper SHALL be installed before restore and guest file injection, so both can read journaled files.

### Requirement 5: Machine files

**User Story:** As a user, I want to export my whole Linux as one file and import it elsewhere, so that my machine is portable.

#### Acceptance Criteria

1. WHEN the user exports, THE Journal SHALL produce a gzip Machine_File with a header (Inode_Table, body index) followed by bodies.
2. WHEN the user imports a Machine_File for the same Base_Image, THE Journal SHALL replace the saved state in one transaction and reload.
3. IF a Machine_File was made from a different Base_Image, THEN THE Journal SHALL refuse it with a clear error.
4. WHEN the user chooses Reset Linux, THE desktop SHALL delete the database and reload.

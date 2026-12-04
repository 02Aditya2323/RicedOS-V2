# Requirements Document

## Introduction

This document specifies the Shared RootFS Bridge: the layer that lets the desktop read and
write the exact filesystem Linux runs on. Linux mounts its root over virtio-9p from v86's
`fs9p`, a tree held in JavaScript memory. The bridge (`src/runtime/fs.ts`) works directly
on that tree, so a file saved in Code is visible to `cat` at once, and a folder made by
`mkdir` appears in Files without a refresh.

## Glossary

- **RootFS**: the bridge class in `src/runtime/fs.ts` that operates on `fs9p`.
- **fs9p**: v86's in-memory filesystem, the same structure the kernel mounts as its root.
- **Base_File**: a Debian file listed in `fs.json`, fetched over HTTP by content hash on first read.
- **Change_Feed**: the stream of `files` events (`structure` or `content`, with paths) sent to the desktop.
- **Live_Mount**: a kernel or tmpfs mount that hides the 9p tree: `/dev`, `/proc`, `/sys`, `/run`, `/tmp`.
- **Protected_Path**: a path the desktop may not delete or rename (`/`, `/etc`, `/usr`, `/home/user` and others in `PROTECTED`).
- **Revision**: the SHA-256 of a text file's bytes when an editor loaded it.

## Requirements

### Requirement 1: File operations on the shared tree

**User Story:** As a user, I want Files and Code to work on the real Linux files, so that what I click and what I type always agree.

#### Acceptance Criteria

1. THE RootFS SHALL provide list, stat, read, write, mkdir, symlink, chmod, chown, rename, recursive copy and delete on fs9p.
2. WHEN the RootFS writes an existing file, THE RootFS SHALL overwrite it in place, keeping its inode number, permissions, hard links and open guest handles.
3. WHEN the RootFS resolves a path, THE RootFS SHALL follow Unix symlink rules with a limit of 40 links.
4. WHEN the desktop writes a file, THE guest SHALL read the new bytes on its next read with no remount (9p `cache=none`).
5. IF a text read exceeds 2 MiB or a transfer exceeds 256 MiB, THEN THE RootFS SHALL refuse it with an error.

### Requirement 2: Safe editor saves

**User Story:** As a user, I want the editor to stop me overwriting a file that bash changed, so that I never lose work silently.

#### Acceptance Criteria

1. WHEN the desktop reads a text file for editing, THE RootFS SHALL return its text and Revision.
2. WHEN the editor saves, THE RootFS SHALL write only if the file's current SHA-256 equals the given Revision.
3. IF the Revision differs, THEN THE RootFS SHALL refuse the save and THE editor SHALL show a conflict.

### Requirement 3: Change feed

**User Story:** As a user, I want Files, Code and Git to update when Linux changes files, so that I never press refresh.

#### Acceptance Criteria

1. THE RootFS SHALL wrap `link_under_dir`, `unlink_from_dir` and `NotifyListeners("write")` to observe every change made by the guest.
2. THE RootFS SHALL keep a child → parent index so that each change maps to real folder paths.
3. THE RootFS SHALL throttle guest-originated events to about one per second.
4. WHEN the desktop itself changes a file, THE RootFS SHALL report it immediately and not report it a second time from the hook.

### Requirement 4: Live kernel folders

**User Story:** As a user, I want to browse `/proc` in Files, so that I can see what Linux sees.

#### Acceptance Criteria

1. IF the desktop writes under a Live_Mount, THEN THE RootFS SHALL refuse the write.
2. WHEN the desktop lists or reads a path under a Live_Mount, THE runtime SHALL route it to the agent (`live-list`, `live-read`), read-only.

### Requirement 5: Protected paths

**User Story:** As a user, I want a misclick to not delete `/etc`, so that I cannot brick Linux from the file manager.

#### Acceptance Criteria

1. IF the desktop deletes or renames a Protected_Path, THEN THE RootFS SHALL refuse it with an error.

### Requirement 6: Base file loading

**User Story:** As a user, I want Linux to start before 500 MB of Debian is downloaded, so that boot takes seconds.

#### Acceptance Criteria

1. THE runtime SHALL fetch each Base_File by its content hash only on first read.
2. THE runtime SHALL keep an LRU of up to 160 MB of Base_File bodies in front of `load_from_server`.
3. WHEN the LRU serves a body, THE runtime SHALL hand out a copy, because v86 may write into the buffer.
4. THE service worker SHALL cache Base_Files, whose names never change.

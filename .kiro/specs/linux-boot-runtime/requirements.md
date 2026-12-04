# Requirements Document

## Introduction

This document specifies the Linux Boot Runtime of RicedOS v2: the part that turns a
browser tab into an x86 PC running Linux 6.8.12 and Debian 10 i386. It covers asset
verification, emulator construction in a worker, the boot chain into Debian, the signal
that Linux is ready, and the single-tab rule.

## Glossary

- **Machine**: the v86 emulator instance plus its filesystem, agent link and network card (`src/runtime/machine.ts`).
- **Machine_Worker**: the dedicated module worker that hosts the Machine (`src/runtime/worker.ts`).
- **Boot_Manifest**: `public/boot-manifest.json`, listing each boot asset with its size and SHA-256.
- **Boot_Asset**: kernel bzImage, BIOS, VGA BIOS, v86 WASM, or initrd.
- **Guest_Files**: files from `src/guest/files.json` written into the Linux tree before every boot.
- **HELLO**: the agent's first frame (type 0x80) on virtio-console port 1.
- **Phase**: the Machine's state: `idle`, `loading`, `booting`, `running` or `error`.
- **Owner_Lock**: the Web Lock named `ricedos-rootfs-owner`.

## Requirements

### Requirement 1: Boot asset verification

**User Story:** As a user, I want the runtime to refuse a broken or wrong kernel, so that a bad download gives a clear error instead of a crash deep inside the emulator.

#### Acceptance Criteria

1. WHEN the Machine loads a Boot_Asset, THE Machine SHALL compare its byte length and SHA-256 with the Boot_Manifest entry before use.
2. IF a Boot_Asset's size or SHA-256 differs from the Boot_Manifest, THEN THE Machine SHALL enter Phase `error` with a message that names the asset.
3. WHEN the Machine loads the kernel, THE Machine SHALL check the Linux boot protocol header before passing it to v86.
4. THE `npm run assets:prepare` command SHALL download each Boot_Asset, verify it and write the Boot_Manifest.

### Requirement 2: Emulator construction

**User Story:** As a user, I want Linux to run without freezing the desktop, so that windows, animations and typing stay smooth while Linux works.

#### Acceptance Criteria

1. THE Machine SHALL run inside the Machine_Worker and not on the main thread.
2. THE Machine SHALL construct v86 with `autostart: false` and apply the saved journal before the CPU starts.
3. THE Machine SHALL write all Guest_Files into the filesystem tree before the CPU starts.
4. WHEN v86 reports `emulator-loaded`, THE Machine SHALL switch v86's yield path to a same-thread MessageChannel.
5. THE Machine SHALL accept a guest memory size between 256 and 1024 MiB.

### Requirement 3: Boot chain and readiness

**User Story:** As a user, I want the desktop to say Linux is ready only when I can really use it, so that my first command never goes nowhere.

#### Acceptance Criteria

1. WHEN the agent sends HELLO, THE Machine SHALL set Phase to `running`.
2. WHILE no HELLO has been received, THE Machine SHALL NOT report Phase `running`.
3. IF no HELLO arrives within 180 seconds, THEN THE Machine SHALL set Phase to `error` and keep the boot log.
4. THE initrd `/init` SHALL mount the 9p root with `cache=none` and `switch_root` to `/sbin/rise-init`.
5. THE agent SHALL configure mounts, hostname, accounts, `lo` and `eth0` by direct syscalls before sending HELLO.
6. IF the native agent binary is missing, THEN `rise-init` SHALL start `agent.py` as the full agent.
7. WHEN the agent restarts with a new pid, THE Machine SHALL end open sessions and notify the desktop.

### Requirement 4: Single owner

**User Story:** As a user, I want a second tab to be refused, so that two machines never write to the same saved Linux.

#### Acceptance Criteria

1. WHEN the desktop starts the runtime, THE LinuxRuntime SHALL request the Owner_Lock before starting the Machine_Worker.
2. IF the Owner_Lock is held by another tab, THEN THE LinuxRuntime SHALL NOT start a Machine and SHALL tell the user to use one tab.

### Requirement 5: Diagnostics

**User Story:** As a developer, I want boot timings and fetch counts, so that I can measure changes instead of guessing.

#### Acceptance Criteria

1. THE Machine SHALL report per-stage boot timings, boot asset bytes, fetch count and bytes, fetches before ready, and cache hits.
2. THE desktop SHALL show these diagnostics in Settings → System → Machine.
3. THE `npm run bench:boot` command SHALL print time to agent and fetch counts for repeated boots.

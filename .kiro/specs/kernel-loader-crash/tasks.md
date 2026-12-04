# Implementation Plan: Kernel loader crash at boot

## Tasks

- [x] 1. Reproduce and confirm the root cause
  - [x] 1.1 Map minified `kd` to upstream `load_kernel` at v86 `9457e7a`
  - [x] 1.2 Inspect the kernel file: 223,935 bytes, HTML
  - [x] 1.3 Confirm BIOS and WASM hashes match upstream; rule out audio and RAM
  - _Requirements: Current 1_

- [x] 2. Verified boot assets
  - [x] 2.1 Fetch Linux 6.8.12 bzImage; record size and SHA-256 in `boot-manifest.json`
  - [x] 2.2 Verify every asset in `tools/prepare-assets.mjs` and at runtime; check the boot header
  - [ ]* 2.3 Automated test: an HTML file served with HTTP 200 as the kernel fails validation
  - _Requirements: Expected 1, Unchanged 1_

- [x] 3. Honest readiness
  - [x] 3.1 Set `running` only on HELLO; 180 s timeout keeps the boot log
  - _Requirements: Expected 2, Unchanged 3_

- [x] 4. Boot into Debian, not Buildroot
  - [x] 4.1 Generate initrd `/init` overlay (`tools/build-initrd.py`); `switch_root` to `/sbin/rise-init`
  - [x] 4.2 Convert the ext2 image to a 9p tree (`npm run rootfs:prepare`); check with `npm run rootfs:check`
  - _Requirements: Expected 3, Expected 4_

- [x] 5. Terminal output per session
  - [x] 5.1 Move terminals to agent sessions; remove per-pane serial listeners
  - _Requirements: Expected 5_

- [x] 6. Record the root cause in `DEBUG.md`

- [x] 7. Checkpoint
  - `npm run assets:check`, `npm run test:guest`, `npm run test:browser` pass

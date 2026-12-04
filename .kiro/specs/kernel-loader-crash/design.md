# Design Document: Kernel loader crash at boot

## Root Cause Analysis

| Step | Finding | Evidence |
| --- | --- | --- |
| 1 | `kd` in `libv86.js` is v86's kernel loader | Matched against upstream `src/kernel.js` at commit `9457e7a` |
| 2 | The loader views the bzImage as `Uint16Array`/`Uint32Array` | Same source; an odd length throws `RangeError` |
| 3 | `buildroot-bzimage68.bin` was 223,935 bytes of HTML | File size and contents; the rootfs tarball was HTML too |
| 4 | BIOS and WASM matched upstream | SHA-256 compared with the pinned release |
| 5 | Audio and RAM cannot fix it | The loader throws on the file's length, whatever the settings |

A GitHub HTML page had been saved in place of the kernel. Nothing checked the bytes, and the loader is the first code that cares about their shape.

Four more defects were hidden behind the first crash: a premature "Linux running" status,
Buildroot's embedded `/init` masking Debian, no shared filesystem in the ext2 setup, and
lost serial output for inactive panes.

## Fix

1. **Verified assets.** Replace the kernel with Linux 6.8.12 (`10,068,480` bytes) from the
   v86 asset host. Record size and SHA-256 of kernel, BIOS, VGA BIOS, WASM and generated
   initrd in `public/boot-manifest.json`. Check them in `tools/prepare-assets.mjs` and again
   at runtime, plus the Linux boot header magic in the bzImage.
2. **Honest phase.** `running` only on the agent's HELLO, with a 180 s timeout.
3. **Own `/init`.** A tiny generated initrd replaces `/init` on top of the kernel's embedded
   BusyBox initramfs: mount host9p with `cache=none`, `switch_root` to Debian.
4. **9p root, not ext2.** Convert the ext2 image once into `fs.json` + content-addressed
   files so `fs9p` is the shared tree.
5. **Per-session channels.** Terminals use agent sessions over virtio-console, each with
   its own channel; serial stays for the boot log and rescue shell.

## Properties to Test

### Property 1: Bug condition is caught

*For any* kernel file that is not a valid bzImage (wrong length, wrong hash, no boot header), boot stops with an error naming the file, and v86 is never constructed.

**Validates: Expected 1**

### Property 2: Fix holds

*For any* boot with verified assets, the phase reaches `running` only after HELLO, and `/etc/debian_version` reads `10.13` in the guest.

**Validates: Expected 2, 3, 4**

### Property 3: No regression

*For any* RAM setting from 256 to 1024 MiB, the verified boot still reaches `running`.

**Validates: Unchanged 1, 2**

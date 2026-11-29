# Initialization failure: actual cause

The Kiro handoff attributed this exception to audio:

```
RangeError: byte length of Uint16Array should be a multiple of 2
at kd (libv86.js:675:86)
```

That diagnosis was incorrect. In the pinned v86 build, `kd` is the Linux **kernel loader**, corresponding to `load_kernel` in upstream `src/kernel.js`. It constructs `Uint16Array` and `Uint32Array` views over the supplied bzImage buffer.

The former `public/v86/buildroot-bzimage68.bin` was a **223,935-byte GitHub HTML document**, not a kernel. Its odd size caused the first typed-array view to throw. RAM size and disabling sound cannot fix an HTML kernel. The alleged rootfs tarball was HTML too. The BIOS and WASM files matched the pinned upstream assets.

The replacement kernel is Linux 6.8.12, 10,068,480 bytes, from `https://i.copy.sh/buildroot-bzimage68.bin`. Its SHA-256 is recorded in `public/boot-manifest.json`, along with the BIOS, WASM and generated initrd. Both the asset preparation tool and runtime verify checksums; the runtime also checks the Linux boot header.

## Problems hidden behind the first crash

1. The supplied Debian disk is a container userspace and has no `/sbin/init` or boot kernel.
2. The Buildroot bzImage embeds an initramfs. Passing `root=host9p` alone still starts its embedded Buildroot `/init`; a successful Buildroot prompt does not prove Debian has booted.
3. The former runtime reported `Linux running` immediately after constructing v86, before asynchronous initialization or boot.
4. The ext2 configuration exposed no shared JS filesystem (`getFilesystem()` returned null).
5. Active-pane filtering lost serial output; per-pane listeners were never removed. Boot output could precede terminal registration.
6. The old bridge unlinked/recreated files on overwrite and relied on unverified filesystem behavior.

## Boot chain now

```text
verified v86 JS + WASM + BIOS (in a dedicated worker)
  → verified Linux 6.8.12 bzImage
  → tiny generated /init overlay on the embedded BusyBox initramfs
  → mount host9p (cache=none); copy BusyBox + uClibc into /usr/lib/ricedos once
  → switch_root to the converted Debian root
  → /sbin/rise-init (injected by the desktop before boot)
      ├─ native agent: system setup by syscalls, PTYs over /dev/hvc1, HELLO
      │     └─ agent.py --helper for JSON requests
      └─ root rescue shell on ttyS0
```

The custom initrd contains only the replacement `/init`. It reuses the BusyBox in
this exact kernel's embedded initramfs. Replacing the kernel means validating that
assumption again.

## Troubleshooting

- `npm run assets:check`: verifies installed kernel, BIOS, WASM and initrd against the manifest.
- `npm run assets:prepare`: repairs downloads and rebuilds the small initrd. Downloads use pinned hashes and fail on mismatch.
- `npm run rootfs:check`: checks all manifest references, sizes, hashes, required files and i386 ELF architecture.
- `__ricedosRuntime.getDiagnostics()` in the browser console: phase, error, timings, fetch counts, journal status, and the recent boot log.
- `Linux running` requires the guest agent's HELLO (180 s timeout). The agent logs to `/run/ricedos/agent.log`. If the agent never starts, open Settings → System → rescue console: it is a root shell on the serial line.
- `npm run bench:boot` with `AGENT_LOG=1` prints the agent log after boot.
- If a boot file fetch returns `index.html` with HTTP 200, it still fails validation.
- Linux changes persist in IndexedDB. Settings → System → "Reset Linux to original image" discards them.

Upstream references: [kernel loader](https://github.com/copy/v86/blob/9457e7a/src/kernel.js), [filesystem documentation](https://github.com/copy/v86/blob/9457e7a/docs/filesystem.md), [starter lifecycle](https://github.com/copy/v86/blob/9457e7a/src/browser/starter.js).

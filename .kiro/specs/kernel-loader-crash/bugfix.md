# Bugfix Document: Kernel loader crash at boot

## Summary

Booting failed before any Linux output with:

```
RangeError: byte length of Uint16Array should be a multiple of 2
at kd (libv86.js:675:86)
```

The first diagnosis blamed audio. That was wrong. In the pinned v86 build, `kd` is the
minified kernel loader (`load_kernel` in upstream `src/kernel.js`), which builds
`Uint16Array` and `Uint32Array` views over the bzImage buffer. The file at
`public/v86/buildroot-bzimage68.bin` was a 223,935-byte GitHub HTML page, not a kernel.
Its odd length made the first typed-array view throw. The "rootfs tarball" was HTML too.

## Current Behavior (Defect)

1. WHEN the kernel asset is an HTML page served with HTTP 200 THEN the system passes it to v86 and crashes inside the kernel loader with a `RangeError`.
2. WHEN the crash happens THEN the system has already reported "Linux running", because the status was set right after v86 was constructed.
3. WHEN `root=host9p` is passed THEN the system starts the kernel's embedded Buildroot `/init`, and a Buildroot prompt is mistaken for a Debian boot.
4. WHEN the ext2 configuration is used THEN `getFilesystem()` returns null, so the desktop has no shared filesystem.
5. WHEN a terminal pane is not active THEN its serial output is dropped, and per-pane listeners are never removed.

## Expected Behavior (Correct)

1. WHEN a boot asset's size or SHA-256 differs from `boot-manifest.json`, or the kernel lacks the Linux boot header, THEN the system SHALL stop with an error that names the asset, before constructing v86.
2. WHEN v86 has been constructed but the agent has not sent HELLO THEN the system SHALL NOT report Linux as running.
3. WHEN the kernel boots THEN the system SHALL run our initrd `/init`, mount the 9p root and `switch_root` into Debian's `/sbin/rise-init`.
4. WHEN the machine starts THEN the system SHALL expose the 9p tree as the shared filesystem for the desktop.
5. WHEN output arrives for any session THEN the system SHALL deliver it to that session's terminal, active or not.

## Unchanged Behavior (Regression Prevention)

1. WHEN valid, verified assets are used THEN the system SHALL CONTINUE TO boot v86 `0.5.476` with the same BIOS, VGA BIOS and WASM, whose hashes already matched upstream.
2. WHEN sound is enabled or RAM is set between 256 and 1024 MiB THEN the system SHALL CONTINUE TO boot; neither was the cause.
3. WHEN the desktop runs without Linux ready THEN the system SHALL CONTINUE TO show the boot screen and the boot log.

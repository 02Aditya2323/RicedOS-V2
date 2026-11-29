# Rise OS v2

A React desktop console connected to v86 hardware emulation, Linux 6.8.12, and the existing Debian 10 i386 userspace. Debian's root is a JavaScript-owned virtio-9p filesystem, shared with the `RiseFS` bridge. This is the first boot-and-bridge milestone from the original architecture plan.

## Run

```sh
npm install
npm run assets:prepare
# Already generated in this workspace. On a fresh checkout, supply your ext2 image:
npm run rootfs:prepare -- /absolute/path/to/linux.ext2
npm run dev -- --host 127.0.0.1
```

Open http://127.0.0.1:5173. Wait for `root@rise:/home/user#` and the green `Linux running` status. The shell is root inside the emulated guest. It needs no login. Cold boot takes roughly 15 seconds on the development machine; timing varies with browser, cache and hardware.

The rootfs conversion uses Docker and reads the source disk **read-only**. No privileged container or loop mount is needed. A local convenience symlink at `tools/source-linux.ext2` points to the existing disk; it is excluded from builds and version control. The original image is not modified.

```sh
uname -a
cat /etc/debian_version
python3 --version
gcc --version
mount | grep host9p
```

## Browser ↔ guest files

In the development browser console:

```js
await rise.fs.listDirectory('/etc')
await rise.fs.writeFileText('/home/user/hello.py', "print('Hello from the desktop')\n")
rise.runtime.getDiagnostics()
```

Then run `python3 /home/user/hello.py` in the terminal. Conversely, write a file in Linux and read it using `rise.fs.readFileText(path)`. `window.rise` is a development-only handle; application code imports `RiseFS` directly.

Normal files share one 9p tree. `/dev`, `/proc`, and `/sys` are live Linux mounts; the root listing marks their entries as virtual, and direct bridge access below them is rejected. A future guest control channel is needed to inspect their live contents from the desktop.

## Checks

```sh
npm run assets:check
npm run rootfs:check
npm run test:smoke
npm run build
npm run test:production
```

The browser smoke test boots the actual guest, checks the bridge, runs a JS-written Python program and compiles a JS-written C program with GCC. It checks guest writes, overwrites after guest reads, binary/empty files, symlinks, recursive deletion, keyboard input, 2,500 output lines, pane replay/cleanup, and rejects HTML served with HTTP 200 in place of the kernel.

Tests use an installed Brave browser on macOS when available. Else install Playwright Chromium with `npx playwright install chromium`, or set `BROWSER_EXECUTABLE` to a compatible browser executable. The production test runs after `npm run build`.

## Current scope

- Real x86 hardware emulation; 256 MiB guest RAM.
- Real Linux 6.8.12 kernel and the existing Debian 10 i386 root, including Python 3.7 and GCC 8.
- Approximately 493 MB of unique rootfs content on disk, fetched per file as needed. The browser does not download the whole rootfs before boot.
- xterm.js is attached before boot; bytes are batched and buffered for new views. Split panes are **views of the same serial console**, not independent shells.
- Validated boot assets, bounded boot timeout, kernel panic/error detection, real shell readiness, and diagnostic timings.
- Reload creates a fresh guest. **IndexedDB persistence, independent terminal sessions, guest networking, the full graphical desktop/file manager, and benchmark comparisons remain later milestones.**

Debian 10 is retained from the supplied image to prove integration. Upgrading the userspace is a separate image-building task.

## Files

- `src/V86Runtime.ts`: checked boot chain, lifecycle, diagnostics and shared serial console.
- `src/RiseFS.ts`: typed adapter for list/stat/read/write/mkdir/rename/delete, symlink resolution, and in-place overwrite.
- `src/v86-filesystem.ts`: the internal fs9p API surface tied to the pinned v86 version.
- `tools/guest/`: initramfs handoff and minimal Debian PID 1/shell setup.
- `tools/prepare-assets.mjs`: checksum-verified assets and boot manifest.
- `tools/prepare-rootfs.mjs`: reproducible ext2 → hash-addressed 9p conversion.
- `tools/vendor/`: upstream conversion tools and license, pinned at v86 commit `9457e7a`.
- `DEBUG.md`: the actual crash cause and troubleshooting.
- `Rise OS Final Architecture and Execution Plan (v86).md`: original longer-term plan, preserved unchanged.

Old experiments and the invalid HTML rootfs download were moved to `tools/legacy/`. They are historical evidence, not working boot entry points. Previous completion claims have been replaced with verified status.

Detailed results and the Docker rebuild limitation are recorded in [TEST_RESULTS.md](TEST_RESULTS.md).

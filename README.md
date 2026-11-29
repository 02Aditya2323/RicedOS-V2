# RicedOS v2

A riced Linux desktop that runs entirely in the browser, on a **real Linux kernel**
booted on an **emulated x86 PC**. No server runs Linux for you: the browser tab is the
computer.

```text
  RicedOS desktop (React)  ── windows, dock, launcher, Files, Code, Monitor, Settings
          │  LinuxRuntime API (same API the CheerpX-era RicedOS used)
          ▼
  Machine worker (its own thread)
   ├─ v86: x86 PC emulator, x86 → WebAssembly JIT
   │    └─ Linux 6.8.12 → Debian 10 i386, root = virtio-9p
   ├─ shared 9p tree in JS memory  ◄── Files/Code read & write it directly
   ├─ IndexedDB journal            ◄── every change survives reloads
   └─ guest agent link (virtio-console) ── real PTYs, processes, Git, /proc
```

The desktop is the original RicedOS shell (from the CheerpX version), ported
unchanged in look and behaviour: Hyprland-style windows and tiling, four workspaces,
overview, launcher, dock, notifications, video wallpapers, rice presets, graphics
levels, editable keybindings, local sign-in and lock screen, Files (Thunar-style),
Code (CodeMirror with Git panel), Notes, System Monitor, snapshots and backups.

## What is new compared with the CheerpX version

| | CheerpX RicedOS | RicedOS v2 |
| --- | --- | --- |
| Execution | CheerpX syscall translation | Full PC emulation (v86) with a real Linux 6.8 kernel |
| Terminals | 6 virtual consoles + limited "command sessions" | Unlimited real PTYs: job control, resize, vim, htop-style apps |
| Root access | none | `sudo` (passwordless, single-user VM) and a serial rescue console |
| File manager I/O | Python helper per request (30–3000 ms) | Direct calls on the shared 9p tree (microseconds) |
| Live updates | manual refresh | Files and Code follow changes Linux makes, in real time |
| `/proc`, `/sys`, `/dev`, `/tmp` | not browsable | Browsable read-only in Files through the guest agent |
| Persistence | CheerpX block overlay | Atomic inode + changed-file journal in IndexedDB |
| Networking | Tailscale | v86 virtio-net: browser `fetch` (HTTP) or a Wisp relay (full TCP) |
| Threading | emulator on the UI thread | emulator in a dedicated worker; the desktop stays smooth |

## Run

```sh
npm install
npm run assets:prepare          # verified kernel, BIOS, WASM, initrd
# Only on a fresh checkout without public/debian-9p (needs Docker):
npm run rootfs:prepare -- /absolute/path/to/linux.ext2
npm run dev                     # http://localhost:5173
```

Create a local account on first visit; Linux boots behind the boot screen and the
first terminal opens as `user@ricedos`. Production: `npm run build && npm run preview`.

Useful things to try in a terminal: `ricefetch`, `sudo -i`, `python3`, `gcc`,
`vim`, `node`, `cat /proc/cpuinfo`. Open Files at `/proc` to browse the live kernel.

The development handle `window.__ricedosRuntime` exposes the `LinuxRuntime` API in the
browser console, for example `await __ricedosRuntime.listDirectory('/etc')`.

## Measured (headless Brave, M-series Mac, production build)

- Cold boot to a usable desktop and terminal: **8.7 s**. Reboot with restored
  changes: **7.0 s**.
- Downloaded before the desktop is ready: 13.5 MB of verified boot assets plus
  24 Debian files (5.3 MB) of a 493 MB root filesystem. Everything else loads on use.
- Guest agent throughput: a 200 KiB paste in ~1.5 s; 2.3 MB of terminal output in ~3–4 s.

Details and method: [TEST_RESULTS.md](TEST_RESULTS.md).

## Tests

```sh
npm run test:guest        # boots the real VM in Node; checks the guest agent end to end
npm run test:browser      # full desktop in headless Chromium/Brave (dev server)
npm run test:production   # same suite against the production build
npm run bench:boot        # boot timing and download counts
npm run guest:build       # rebuild guest binaries (sudo, native agent) inside the VM
npm run assets:check && npm run rootfs:check
```

Tests use Brave when installed, otherwise Playwright's Chromium
(`npx playwright install chromium`) or `BROWSER_EXECUTABLE`.

## Project layout

- `src/App.tsx`, `src/components/`, `src/workspace/`, `src/styles/`: the RicedOS desktop.
- `src/LinuxRuntime.ts`: the API every app uses; a client of the machine worker.
- `src/runtime/`: the machine (`machine.ts`), 9p bridge (`fs.ts`), journal
  (`journal.ts`), tar backups (`tar.ts`), agent protocol (`agent.ts`), worker
  (`worker.ts`, `host.ts`). The only code that touches v86 internals.
- `src/guest/`: files written into the Linux root before every boot: PID 1
  (`rise-init`), the native agent (`agent.c`), the request helper (`agent.py`),
  `sudo.c`, `ricefetch`, shell profile. Binaries are built in the guest itself.
- `tools/`: asset and rootfs preparation, tests, benchmarks, the Node VM harness.

## Deploying

Any static host works if it serves `dist/` (or `public/` + build) with
`Cross-Origin-Opener-Policy: same-origin`. Cross-origin isolation (COEP) is not
needed: v86 does not use SharedArrayBuffer. The Debian tree is ~14,700 small
content-addressed files under `debian-9p/base/`; serve them with long-lived cache
headers. The service worker also caches them after first use.

## Limits

- 32-bit x86 only; the emulated CPU is roughly a fast Pentium III. Compiling large
  projects is slow.
- The image has no `git`; with networking on (Wisp relay) you can `sudo apt install git`.
  The browser `fetch` backend only reaches HTTP sites that allow CORS.
- Changes are kept per browser profile and origin. Clearing site data removes them;
  download a home backup from Settings → System for durable copies.
- Open RicedOS in one tab at a time (enforced with a Web Lock).

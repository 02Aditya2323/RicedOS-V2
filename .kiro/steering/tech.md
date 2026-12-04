---
inclusion: always
---

# Technology stack

## Runtime layers

| Layer | Technology | Notes |
| --- | --- | --- |
| Emulator | **v86 `0.5.476`** (pinned, build `+g9457e7a`) | x86 PC, x86 → wasm JIT, runs in a dedicated module worker |
| Kernel | Linux 6.8.12 Buildroot bzImage | SHA-256 in `public/boot-manifest.json`; embedded BusyBox initramfs is reused |
| Userspace | Debian 10.13 i386 on a virtio-9p root (`cache=none`) | Converted once from an ext2 image into `public/debian-9p/` |
| Guest code | C (`agent.c`, `ricedos.c`, `sudo.c`), Python 3.7 (`agent.py`), sh (`rise-init`) | Compiled **inside** the VM by `npm run guest:build`; shipped as `.b64` |
| Desktop | React 19, TypeScript 7, Vite 8 | No UI framework; hand-written CSS in `src/index.css` and `src/styles/` |
| Terminal | xterm.js 6 + fit + WebGL addons | `convertEol` off: bytes come from a real PTY |
| Editor | CodeMirror 6 with language packs | Saves check a SHA-256 revision |
| Database | sql.js (SQLite in WASM) | Also stores the local account |
| Icons | lucide-react + our own drawn set in `workspace/appIcons.ts`, `fileIcons.ts` | No third-party icon licences in the app/file sets |
| Server | Node (`server/serve.mjs`), `ws` | Static files + Wisp relay at `/wisp/` |
| Tests | Playwright (headless Brave/Chromium), a Node VM harness | Live emulator runs, never mocks |

## Hard constraints

- **v86 is pinned.** Everything that touches v86 internals lives in `src/runtime/` and is
  typed in `src/runtime/v86-internals.ts`. Upgrading v86 means re-running
  `npm run test:guest && npm run test:browser` and re-checking ARCHITECTURE.md §10.
- **32-bit x86 only.** The emulated CPU is roughly a fast Pentium III. Each fork+exec in
  the guest costs 100–400 ms, so boot-critical setup uses direct syscalls in C, not shell.
- **No SharedArrayBuffer.** v86 is single-threaded here, so the page needs only
  `Cross-Origin-Opener-Policy: same-origin`, not full cross-origin isolation.
- **Boot assets are verified.** Kernel, BIOS, VGA BIOS, v86 WASM and initrd are checked by
  size and SHA-256 (plus the bzImage header) before boot. Never load an unverified asset.
- **Debian files are content-addressed.** `debian-9p/base/<sha256-prefix>.bin` names never
  change, so they are served with long cache lifetimes and cached by the service worker.

## Commands

```sh
npm install
npm run assets:prepare            # download + verify kernel, BIOS, WASM, initrd
npm run rootfs:prepare -- /abs/path/linux.ext2   # ext2 → public/debian-9p (needs Docker)
npm run dev                       # http://localhost:5173, desktop + relay
npm run build && npm run serve    # production on http://127.0.0.1:8080
npx tsc --noEmit -p .             # typecheck (fast; TS 7)
npm run test:guest                # real VM in Node: agent, PTYs, previews, ricedos CLI
npm run test:network              # real VM + relay (APT=1 adds apt and git)
npm run test:browser              # full desktop in headless Brave/Chromium
npm run test:production           # same suite against the production build
npm run bench:boot -- prod 3      # boot timing and fetch counts
npm run guest:build               # rebuild agent, sudo, ricedos inside the VM
```

## Environment variables (server)

`PORT`, `HOST`, `RICEDOS_ALLOWED_HOSTS` (comma list for the Host/Origin check) and
`RICEDOS_RELAY_PRIVATE=1` (allow private/loopback destinations; development only).

## Do not add

- A state library (Redux, Zustand). Desktop state lives in `useDesktop` and
  `usePersonalization`.
- A CSS framework. The rice look depends on hand-tuned CSS variables.
- A second emulator or a CheerpX dependency. CheerpX was the previous build and is gone.
- Any server-side Linux execution.

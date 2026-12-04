# RicedOS v2

A riced Linux desktop that runs entirely in the browser, on a **real Linux kernel**
booted on an **emulated x86 PC**. No server runs Linux for you: the browser tab is the
computer. The RicedOS server only serves files and relays the VM's network traffic.

```text
  RicedOS desktop (React) ── windows, dock, launcher, Files, Code, Preview, Software, SQLite…
          │  LinuxRuntime API                         ▲ service worker: /__guest/<port>/ → Linux
          ▼                                           │
  Machine worker (its own thread)
   ├─ v86: x86 PC emulator, x86 → WebAssembly JIT
   │    └─ Linux 6.8.12 → Debian 10 i386, root = virtio-9p
   ├─ shared 9p tree in JS memory   ◄── Files/Code/Viewer/SQLite read & write it directly
   ├─ IndexedDB journal (lazy)      ◄── every change survives reloads; exportable machine file
   ├─ guest agent (virtio-console)  ── PTYs, processes, Git, /proc, TCP into Linux, events
   └─ virtual router (net.ts)       ── virtio-net → Wisp relay (/wisp/) → the internet
```

The desktop is the original RicedOS shell (Hyprland-style windows and tiling, four
workspaces, overview, launcher, dock, notifications, video wallpapers, rice presets,
graphics levels, keybindings, local sign-in and lock screen), with a new icon set and
top bar, plus apps that only make sense on this architecture.

## Apps

| App | What it does |
| --- | --- |
| Terminal | Unlimited real bash PTYs: job control, resize, vim, htop, tmux |
| Files | Finder-style: icon, list and column views, image thumbnails, Quick Look (Space), preview pane, Get Info, drag to move, drop to upload; follows Linux changes live; `/proc` browsable |
| Code | CodeMirror editor with explorer, tabs and a Git panel |
| Notes | Quick notes in your home folder |
| System Monitor | Guest processes, memory, signals |
| **Web Preview** | Web servers running in Linux (`python3 -m http.server`, Flask, Node, PHP…) in a desktop window, including servers bound to `localhost` |
| **Software** | One-click install of curated Debian packages (git, htop, neovim, Go, Rust, ImageMagick, neofetch…) or anything in the archive, with live apt output |
| **SQLite Studio** | SQLite compiled to WebAssembly, opening `.db` files that live in Linux; native-speed queries |
| **Viewer** | Images (with folder navigation), video, audio, PDF, Markdown and HTML from Linux |

## Linux ⇄ desktop

Programs in Linux can drive the desktop:

```sh
python3 -m http.server 8000      # a notification offers "Open preview"
ricedos preview 8000             # or open it directly
xdg-open report.pdf              # Viewer; folders open in Files, .db in SQLite Studio
ricedos notify "Build done" ok   # also: notify-send
make 2>&1 | ricedos copy         # to the browser clipboard (also: pbcopy)
ricedos theme                    # list rice presets; ricedos theme ember applies one
ricedos wallpaper ~/moon.png     # any image or video file in Linux
```

`$BROWSER` is set, so `python -m webbrowser`, git and npm open links on the desktop too.

## Networking

Linux has a virtio network card. Its packets are handled by a small router in the
browser (`src/runtime/net.ts`), which sends TCP and UDP through a **Wisp relay built
into the RicedOS server** (same origin, `/wisp/`). So `apt install`, `pip`, `git clone`,
`curl https://`, `ssh` and DNS all work out of the box. Settings → System → Network shows
traffic and lets you choose another relay, browser `fetch()` (HTTP only), or offline.

apt points at `archive.debian.org` (Debian 10 is archived) and ships with the image's
package lists, so `sudo apt install git` works before any `apt update`.

## Run

```sh
npm install
npm run assets:prepare          # verified kernel, BIOS, WASM, initrd
# Only on a fresh checkout without public/debian-9p (needs Docker):
npm run rootfs:prepare -- /absolute/path/to/linux.ext2
npm run dev                     # http://localhost:5173 (desktop + relay)
```

Production: `npm run build && npm run serve` (`http://127.0.0.1:8080`, desktop and relay
from one Node server; `PORT`, `HOST`, `RICEDOS_ALLOWED_HOSTS` and
`RICEDOS_RELAY_PRIVATE=1` configure it). `npm run preview` works too.

Create a local account on first visit; Linux boots behind the boot screen and the first
terminal opens as `user@ricedos`. Try `ricefetch`, `sudo -i`, `python3`, `gcc`, `vim`,
`node`, `sudo apt install neofetch && neofetch`.

The development handle `window.__ricedosRuntime` exposes the `LinuxRuntime` API in the
browser console, for example `await __ricedosRuntime.listDirectory('/etc')`.

## Measured (production build, Apple Silicon)

- Boot to a usable desktop: **9.8 s** on a first visit, **6.1 s** with saved changes.
- HTTPS from Linux: `curl https://example.com` in 1.6–1.9 s (DNS 0.5 s, TLS handshake in
  the emulated CPU ~1 s). Downloads ~3–4 MiB/s, uploads ~4 MiB/s.
- `apt-get install git` 96 s; a small package ~25 s; `git clone` (HTTPS) 4.6 s.
- Previews: a request to a server in Linux is answered in tens of milliseconds.

Details and method: [TEST_RESULTS.md](TEST_RESULTS.md).

## Tests

```sh
npm run test:guest        # real VM in Node: agent, PTYs, previews, ricedos CLI (13 checks)
npm run test:network      # real VM + relay: DNS, HTTPS, throughput, inbound TCP (APT=1: apt + git)
npm run test:browser      # full desktop in headless Brave/Chromium (14 checks)
npm run test:production   # same suite against the production build
npm run bench:boot        # boot timing and download counts
npm run guest:build       # rebuild guest binaries (agent, sudo, ricedos) inside the VM
node tools/icon-sheet.mjs icons.html   # review the app icon set
```

## Project layout

- `src/App.tsx`, `src/components/`, `src/workspace/`, `src/styles/`: the desktop.
  `workspace/appIcons.ts` and `workspace/fileIcons.ts` are the app and file icon sets
  (drawn for RicedOS, no third-party icon licences); `components/shell/` the bar, dock and
  overlays; `components/settings/` the Settings pages; `components/files/` Quick Look.
- `src/LinuxRuntime.ts`: the API every app uses; a client of the machine worker.
- `src/runtime/`: machine, 9p bridge, journal, network (`net.ts`), guest HTTP client
  (`http.ts`), agent protocol, worker. The only code that touches v86 internals.
- `src/guest/`: written into Linux before every boot: PID 1, the native agent
  (`agent.c`), the request helper (`agent.py`), `sudo.c`, `ricedos.c`, apt config.
- `server/`: the Wisp relay (`relay.mjs`) and the production server (`serve.mjs`).
- `public/sw.js`: service worker (Debian file cache, `/__guest/` previews).
- `tools/`: asset and rootfs preparation, tests, benchmarks, the Node VM harness.
- `.kiro/`: Kiro steering, specs and hooks (see `.kiro/README.md`). The original folder was lost by accident and was rebuilt on 4 December 2026 from the code as built.

## Deploying

`npm run serve` behind a TLS proxy is the simplest complete deployment. For a static host
(serving `dist/` with `Cross-Origin-Opener-Policy: same-origin`), run the relay elsewhere
and set its `wss://` URL in Settings → Network, or Linux stays offline. The Debian tree
is ~14,700 content-addressed files under `debian-9p/base/`: serve them with long cache
lifetimes.

The relay is an open TCP proxy for whoever can reach it, so it only accepts WebSocket
connections from pages it served (Host and Origin checks) and refuses private and
loopback destinations unless `RICEDOS_RELAY_PRIVATE=1`.

## Limits

- 32-bit x86 only; the emulated CPU is roughly a fast Pentium III. apt and compilers
  are slow; prefer installing several packages in one go.
- Debian 10 is archived: no security updates.
- Changes are kept per browser profile and origin. Export a machine file from
  Settings → System to move or back up the whole Linux.
- Open RicedOS in one tab at a time (enforced with a Web Lock).

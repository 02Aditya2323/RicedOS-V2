<p align="center">
  <img src="docs/assets/banner.png" alt="RicedOS V2: a real Linux machine in your browser" width="100%" />
</p>

<p align="center">
  <b>A real Linux computer in one browser tab.</b><br/>
  Linux 6.8 kernel · Debian userspace · an x86 PC emulated in WebAssembly · a riced, Hyprland-style desktop built from scratch.
</p>

<p align="center">
  <a href="https://ricedos-v2-production.up.railway.app"><b>Live demo</b></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="ARCHITECTURE.md">Deep dive</a> ·
  <a href="TEST_RESULTS.md">Measurements</a> ·
  <a href=".kiro/README.md">Built with Kiro</a>
</p>

<p align="center">
  <img alt="Kiroween 2026" src="https://img.shields.io/badge/Kiroween-2026-ff7a18?style=flat-square" />
  <img alt="Linux 6.8.12" src="https://img.shields.io/badge/Linux-6.8.12-fcc624?style=flat-square&logo=linux&logoColor=black" />
  <img alt="Debian 10 i386" src="https://img.shields.io/badge/Debian-10%20i386-a81d33?style=flat-square&logo=debian" />
  <img alt="v86 WebAssembly" src="https://img.shields.io/badge/v86-WebAssembly-654ff0?style=flat-square&logo=webassembly&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black" />
  <img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript-7-3178c6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Deployed on Railway" src="https://img.shields.io/badge/deploy-Railway-0b0d0e?style=flat-square&logo=railway" />
</p>

---

## What is RicedOS?

RicedOS boots a **real Linux kernel** on an **emulated x86 PC** inside your browser. No
server runs Linux for you: the tab *is* the computer. The server only sends files and
relays network traffic.

On top of that Linux sits a desktop I built from scratch, inspired by Linux *ricing*
(customizing a desktop until it is truly yours) and Hyprland-style tiling.

> Open a URL, sign in, and you have Debian with `bash`, `python3`, `gcc`, `node`, `git`,
> `vim`, `apt` and real internet. Close the tab and your machine is still there next time.

## Why it matters

| Use case | How RicedOS helps |
| --- | --- |
| **Windows users** | A real Linux shell in a tab: no WSL, no dual boot, no VM to set up |
| **SSH and remote work** | Install `openssh-client` and reach your servers from any laptop, even a locked-down one |
| **Development** | Run scripts, use git, compile C, test APIs with `curl`, preview web apps on the desktop |
| **Learning Linux** | Break things safely, then reset in seconds |
| **Workshops, interviews, CTFs** | Everyone gets the same machine from one link |
| **Unknown scripts** | Try them in a disposable machine that never touches your OS |
| **Portability** | Export your whole Linux as one `.ricedos` file and import it on another computer |

## Screenshots

| | |
| --- | --- |
| ![Login screen](docs/assets/screen-login.jpg) **Lock screen** with a clock and local sign-in | ![Boot screen](docs/assets/screen-boot.jpg) **Boot**: verified assets, v86, Linux, agent |
| ![ricefetch in the terminal](docs/assets/screen-terminal.jpg) **Real Linux** on the Haunted rice | ![Six tiled terminals](docs/assets/screen-tiling.jpg) **Tiling** windows and workspaces |
| ![Files and terminal side by side](docs/assets/screen-files.jpg) **One filesystem**: `mkdir` in bash appears in Files | ![cmatrix installed with apt](docs/assets/screen-cmatrix.jpg) **Real internet**: `apt install cmatrix` |
| ![System Monitor](docs/assets/screen-monitor.jpg) **System Monitor** with real guest processes | |

## Features

### A real machine
- **Linux 6.8.12 + Debian 10 (i386)** on [v86](https://github.com/copy/v86), an x86 PC emulator that compiles x86 to WebAssembly.
- **Real PTYs**: any number of `bash` terminals with job control, resize, `vim`, `htop` and `tmux`.
- **Real networking**: `apt`, `pip`, `git clone`, `curl https://`, DNS and SSH work through a built-in Wisp relay.
- **Persistence**: every change is saved in the browser (IndexedDB) and survives reloads.
- **Machine files**: export and import the whole Linux, packages included.

### A desktop built for it
- **Hyprland-style shell**: tiling and floating windows, four workspaces, overview, launcher, dock, notifications and keybindings.
- **Rice it**: presets, accent colours, glass and blur, live video wallpapers with sound, terminal colours and graphics levels.
- **Haunted rice for Kiroween**: graveyard wallpaper, drifting fog, bats and embers, a pumpkin-lit bar and dock, and a jack-o'-lantern in `ricefetch`. It pauses whenever it would cost frames.

### Apps that only make sense here
| App | What it does |
| --- | --- |
| Terminal | Real `bash` PTYs over the guest agent |
| Files | Finder-style views, thumbnails, Quick Look (Space), drag to move, drop to upload, live updates from Linux, browsable `/proc` |
| Code | CodeMirror 6 editor with explorer, tabs and a Git panel |
| Web Preview | Servers running in Linux (`python3 -m http.server`, Flask, Node) in a desktop window, even when bound to `localhost` |
| Software | One-click Debian packages with live `apt` output |
| SQLite Studio | SQLite in WebAssembly, opening `.db` files that live in Linux |
| Viewer | Images, video, audio, PDF, Markdown and HTML from Linux |
| System Monitor | Guest processes, memory and signals |
| Notes · Settings | Notes in your home folder; appearance, wallpaper, terminal, keyboard, network, storage |

### Linux drives the desktop

```sh
python3 -m http.server 8000      # a notification offers "Open preview"
ricedos preview 8000             # or open it directly
xdg-open report.pdf              # Viewer; folders open in Files, .db in SQLite Studio
ricedos notify "Build done" ok   # also: notify-send
make 2>&1 | ricedos copy         # to the browser clipboard (also: pbcopy)
ricedos theme haunted            # apply a rice; `ricedos theme` lists them
ricedos wallpaper ~/moon.png     # any image or video file in Linux
ricefetch                        # system summary
```

`$BROWSER` is set, so `python -m webbrowser`, git and npm open links on the desktop too.

## Architecture

<p align="center">
  <img src="docs/assets/architecture.svg" alt="RicedOS V2 system architecture" width="100%" />
</p>

| Layer | Runs in | Job |
| --- | --- | --- |
| **Desktop** (React + TypeScript) | Main thread | Every pixel: windows, apps, themes |
| **LinuxRuntime** | Main thread | The one typed API every app uses |
| **Machine worker** | Dedicated Web Worker | v86, boot, filesystem, journal, agent, network |
| **RootFS** (virtio-9p) | Worker | One file tree shared by Linux and the desktop |
| **Journal** | Worker + IndexedDB | Atomic saves, lazy restore, machine files |
| **Guest agent** (C) | Inside Linux | PTYs, requests, TCP channels, events over virtio-console |
| **GuestNetwork** | Worker | Virtual NIC flows → Wisp streams |
| **Service worker** | Browser | `/__guest/<port>/` previews, Debian file cache |
| **Server** (Node) | Railway | Static files + Wisp relay at `/wisp/` |

**Key ideas**

1. **One filesystem, two owners.** Linux mounts its root over virtio-9p from a tree in JavaScript memory. Files, Code and SQLite Studio read and write that same tree. There is no sync step.
2. **Lazy by design.** Debian files download only when Linux opens them. The desktop is usable after fetching

   $$\frac{5.3\ \text{MB}}{493\ \text{MB}} \approx 1.1\%$$

   of the root filesystem. Saved changes are restored lazily too, so boot time does not grow with installed packages.
3. **Native agent on the boot path.** A small C agent sets up Linux with direct syscalls (each fork+exec costs 100–400 ms on the emulated CPU), then says HELLO. Linux counts as running only after that.
4. **Real networking, safely.** The relay accepts only pages it served and refuses private and loopback addresses, so it is not an open proxy into your network.

The full design, boot chain, protocol and persistence model are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Tech stack

| Area | Technology |
| --- | --- |
| Emulation | [v86](https://github.com/copy/v86) `0.5.476` (x86 → WebAssembly JIT) |
| Kernel / OS | Linux 6.8.12 (Buildroot bzImage), Debian 10.13 i386 on a virtio-9p root |
| Guest code | C (`agent.c`, `ricedos.c`, `sudo.c`), Python 3.7, POSIX shell |
| Desktop | React 19, TypeScript 7, Vite 8, hand-written CSS |
| Terminal | xterm.js 6 with fit and WebGL addons |
| Editor | CodeMirror 6 with language packs |
| Data | sql.js (SQLite in WebAssembly), IndexedDB |
| Browser APIs | Web Workers, Service Workers, Web Locks, CompressionStream |
| Networking | Wisp v1 over WebSocket (`ws`), Node `net` and `dgram` |
| Icons | Drawn for RicedOS, plus lucide-react for small glyphs |
| Testing | Playwright (headless Brave/Chromium), a Node VM harness |
| Deploy | Docker on Railway |
| Built with | Kiro IDE and Kiro Crew: specs, steering and hooks in [`.kiro/`](.kiro/README.md) |

## Quick start

Requirements: Node 20.19+ or 22.12+, and Docker for the one-time Debian conversion.

```sh
git clone https://github.com/02Aditya2323/RicedOS-V2.git
cd RicedOS-V2
npm install
npm run assets:prepare                                 # kernel, BIOS, WASM, initrd (verified)
npm run rootfs:prepare -- /absolute/path/linux.ext2    # once: ext2 image → public/debian-9p
npm run dev                                            # http://localhost:5173 (desktop + relay)
```

The Debian image used is WebVM's
[`debian_mini_20230519_5022088024.ext2`](https://github.com/leaningtech/webvm/releases/tag/ext2_image).

Create a local account on first visit. Linux boots behind the boot screen, and the first
terminal opens as `user@ricedos`. Try:

```sh
ricefetch
python3 -c "print('hello from Linux in a tab')"
sudo apt install cmatrix && cmatrix
```

Production: `npm run build && npm run serve` serves the desktop and relay on
`http://127.0.0.1:8080`.

### Keyboard

Alt (⌥ on Mac, Ctrl+Alt on Windows and Linux) plus:

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| Enter | New terminal | Space | Launcher |
| E / D / N | Files / Code / Notes | Tab | Workspace overview |
| H J K L | Focus a window | C | Tile or float |
| 1–4 | Switch workspace | F / M / Q | Maximize / minimize / close |
| / | Shortcut guide | | |

Every binding can be changed in Settings → Keyboard.

## Deployment

One container serves everything from one origin. The `Dockerfile`:

1. downloads WebVM's Debian ext2 image and unpacks it into the content-addressed 9p tree,
2. builds the desktop,
3. runs `server/serve.mjs`.

```sh
docker build -t ricedos .
docker run -p 8080:8080 -e RICEDOS_ALLOWED_HOSTS=localhost ricedos
```

On Railway, `railway.json` selects the Dockerfile. Set `RICEDOS_ALLOWED_HOSTS` to your
public domain.

| Variable | Purpose |
| --- | --- |
| `PORT`, `HOST` | Listen address (`0.0.0.0` in a container) |
| `RICEDOS_ALLOWED_HOSTS` | Public hostnames for the relay's Host/Origin check |
| `RICEDOS_RELAY_PRIVATE=1` | Let Linux reach private addresses. Development only |

## Measured performance

Production build, Apple Silicon, headless Brave (details and method in
[TEST_RESULTS.md](TEST_RESULTS.md)):

| Measure | Result |
| --- | --- |
| Boot to a usable desktop, first visit | 9.8 s |
| Boot with saved changes | 6.1 s |
| `curl https://example.com` | 1.6–1.9 s |
| Download throughput | 3–4 MiB/s |
| `git clone --depth 1` over HTTPS | 4.6 s |
| `apt-get install git` | 96 s |

## Tests

Every suite boots the real emulator. Nothing is mocked.

```sh
npm run test:guest        # real VM in Node: agent, PTYs, previews, ricedos CLI (13 checks)
npm run test:network      # real VM + relay: DNS, HTTPS, throughput (APT=1 adds apt and git)
npm run test:browser      # full desktop in headless Brave/Chromium (13 checks)
npm run test:production   # the browser suite against the production build
npm run bench:boot        # boot timing and download counts
```

## Built with Kiro

RicedOS was built with **Kiro IDE** and **Kiro Crew**. The [`.kiro/`](.kiro/README.md)
folder holds:

- **Specs** for every subsystem (requirements, design, tasks): boot runtime, shared
  filesystem, persistence, agent protocol, networking, desktop integration, a bugfix spec
  for the kernel loader crash, and the Halloween theme.
- **Steering** for the product, stack and structure, plus guides that load only for the
  files they cover.
- **Hooks** that block secrets, typecheck each turn, guard the relay's safety code, keep
  the agent protocol in sync across C, Python and TypeScript, and check that every
  published number is measured.

The original `.kiro` folder was lost by accident and was rebuilt on 4 December 2026 from the code as built.

## Project layout

```text
src/
  App.tsx, components/, workspace/, styles/   the desktop
  LinuxRuntime.ts                             the API every app uses
  runtime/                                    machine worker: v86, 9p, journal, agent, network
  guest/                                      code written into Linux before every boot
server/        Wisp relay (relay.mjs) and production server (serve.mjs)
public/        service worker, boot manifest, v86, BIOS, Debian 9p tree (generated)
tools/         asset and rootfs preparation, tests, benchmarks
.kiro/         Kiro specs, steering and hooks
docs/assets/   banner, architecture diagram, screenshots
```

## Limits

- 32-bit x86 only. The emulated CPU is roughly a fast Pentium III, so `apt` and compilers are slow.
- Debian 10 is archived and gets no security updates.
- Changes are kept per browser profile and site. Export a machine file from Settings → Storage to move or back up your Linux.
- Open RicedOS in one tab at a time. A Web Lock enforces this.

## Credits

- [v86](https://github.com/copy/v86) by Fabian Hemmer: the x86 emulator and its Linux kernel image.
- [WebVM](https://github.com/leaningtech/webvm) by Leaning Technologies: the Debian 10 ext2 image.
- [xterm.js](https://xtermjs.org), [CodeMirror](https://codemirror.net), [sql.js](https://sql.js.org), [React](https://react.dev), [Vite](https://vite.dev).

---

<p align="center">Made for <b>Kiroween 2026</b> by <a href="https://github.com/02Aditya2323">Aditya</a>. Your computer, in a tab.</p>

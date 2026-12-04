# RicedOS v2: implemented architecture

This is the architecture as built. The original plan is in
[Rise OS Final Architecture and Execution Plan (v86).md](<Rise OS Final Architecture and Execution Plan (v86).md>);
section 9 below maps each item of its validation list to what was measured.

## 1. Overview

```text
MAIN THREAD                                      MACHINE WORKER (src/runtime/worker.ts)
┌──────────────────────────────────────┐        ┌───────────────────────────────────────────────┐
│ RicedOS desktop (React)              │        │ MachineHost (host.ts)                         │
│  bar · dock · launcher · Files · Code│  RPC   │  ├─ Machine (machine.ts)                      │
│  Preview · Software · SQLite · Viewer│◄──────►│  │   v86: x86 PC, x86 → wasm JIT, 512 MiB    │
│                                      │ post-  │  │   ├─ Linux 6.8.12 (Buildroot bzImage)     │
│ LinuxRuntime.ts  (same API as the    │ Message│  │   ├─ virtio-9p ─► RootFS (fs.ts) ◄─ desktop│
│  CheerpX-era RicedOS)                │        │  │   ├─ virtio-console port 1 ─► AgentClient │
│  · xterm.js views ◄── tty bytes ─────┼────────┼──┤   ├─ ttyS0 ─► boot log + rescue console    │
│  · guestBridge ◄─ service worker     │        │  │   └─ virtio-net ─► GuestNetwork (net.ts)  │
│      (/__guest/<port>/ previews)     │        │  ├─ Journal (journal.ts) ─► IndexedDB (lazy)  │
│  · Web Lock (one tab)                │        │  └─ tar.ts, http.ts                           │
└──────────────────────────────────────┘        └──────────────────┬────────────────────────────┘
                                                                   │ WebSocket (Wisp v1)
SERVER (server/: Vite plugin, or `npm run serve`)                  ▼
  static files · /wisp/ relay (relay.mjs) → TCP/UDP to the internet
INSIDE LINUX (src/guest/, written into the root before each boot)
  /sbin/rise-init          PID 1: starts the agent, keeps a root shell on ttyS0
  ricedos-agent (C)        setup by syscalls (incl. eth0), PTYs, TCP channels, port watcher,
                           desktop socket for `ricedos`, request forwarding
  agent.py --helper        JSON requests: processes, signals, Git, sysinfo, exec, live /proc
  ricedos (C)              CLI for the desktop; also xdg-open, notify-send, pbcopy
  sudo (C, setuid)         passwordless sudo for the single user
```

Linux owns processes, users and permissions. JavaScript owns every pixel. The two
share one filesystem data structure.

## 2. Boot chain

1. `LinuxRuntime.initBase()` takes the `ricedos-rootfs-owner` Web Lock, then starts the
   worker.
2. The worker fetches `boot-manifest.json` and verifies kernel, BIOS, VGA BIOS, v86
   WASM and initrd by size and SHA-256, plus the bzImage header. An HTML page served
   with HTTP 200 cannot pass.
3. `fs.json` (directory tree and metadata of the 493 MB Debian root) loads; its SHA-256
   names the persistence database.
4. v86 is constructed with `autostart: false`. After `emulator-loaded`:
   - the yield path is switched to a same-thread `MessageChannel` (`fastYield`),
   - the saved journal is applied to the in-memory tree,
   - guest files from `src/guest/files.json` are written into the tree,
   - the change feed is hooked, then the CPU starts.
5. Kernel → initrd `/init` (BusyBox from the kernel's embedded initramfs): mount 9p
   (`cache=none`), copy BusyBox + its uClibc once into `/usr/lib/ricedos/`,
   `switch_root` to `/sbin/rise-init`.
6. `rise-init` starts the native agent and a root shell on the serial line. The agent
   mounts `/run`, `/tmp`, `/dev/pts`, `/dev/shm`, sets the hostname, fixes accounts and
   home ownership, configures `lo` and `eth0` (192.168.86.100/24, gateway and DNS
   192.168.86.1) with ioctls, links missing tools to BusyBox and the `ricedos` shims, and
   only then says HELLO. All of this uses direct syscalls: each fork+exec costs
   100–400 ms on the emulated CPU.
7. HELLO marks Linux as running. The Python request helper starts in the background.

## 3. Shared filesystem (RootFS)

`src/runtime/fs.ts` works directly on v86's `fs9p`, the same structure the kernel
mounts. List, stat, read, write (in-place, so inode, permissions, hard links and open
guest handles are kept), mkdir, symlink, chmod, chown, rename, recursive copy and
delete, with Unix symlink resolution (40-link limit). Editor saves check a SHA-256
revision and refuse to overwrite a file changed elsewhere.

- **Change feed.** `link_under_dir` / `unlink_from_dir` / `NotifyListeners("write")`
  are wrapped. This keeps an exact child → parent index, so a change made by Linux maps
  to real folder paths. Events are throttled to about one per second and reach Files,
  Code and Git as the `files` event. Changes made by the desktop are reported
  immediately and not twice.
- **Live kernel folders.** `/dev`, `/proc`, `/sys`, `/run`, `/tmp` are kernel or tmpfs
  mounts that hide the 9p tree. The bridge refuses them, and the runtime routes reads
  to the agent (`live-list`, `live-read`), read-only.
- **Base file cache.** Base files arrive over HTTP by content hash. v86 drops a file's
  bytes when the guest closes it, so a 160 MB LRU of bodies sits in front of
  `load_from_server`. It hands out copies, because v86 may write into its buffer. This
  removed ~600 repeated downloads per boot.

## 4. Persistence (journal.ts)

- One IndexedDB database per base image: `RicedOSRootfs-<sha256(fs.json)[0:16]>`.
  Inode ids come from the order of `fs.json`, so a rebuilt image gets a fresh journal,
  and the old one stays listed in Settings for deletion.
- Each save writes the whole inode table (`Inode.get_state()`, locks cleared) plus the
  bodies of changed files only: files with in-memory data that are not
  `STATUS_ON_STORAGE`. Bodies are skipped when their size, mtime and version are
  unchanged. Everything goes in **one transaction** across both stores, so a killed tab
  leaves the old or the new state, never a mix.
- Triggers: the change feed (debounced 1.5 s, at most 8 s), plus a 3 s fingerprint of
  the inode table. The fingerprint catches 9p `setattr` (chmod, chown, truncate, utime),
  which has no v86 hook. The desktop also flushes on `pagehide` and when the tab is
  hidden.
- Restore runs before the CPU starts and replaces `fs.inodes`, the qid counter and
  sizes. It is **lazy**: each saved file becomes an "on storage" inode with the key
  `journal:<id>`, exactly like a base file keyed by its hash, and its body is read from
  IndexedDB only when Linux or the desktop opens it. Boot time and memory therefore do
  not grow with the packages a user installs. The storage wrapper is installed before
  restore and injection, so both can read journaled files.
- **Machine files.** Settings → System exports the whole journal (header with the inode
  table and body index, then the bodies, gzip) as a `.ricedos` file. Importing replaces
  the saved state in one transaction and reloads: the same Linux, files and installed
  packages included, in another browser or on another computer. Files are tied to the
  base image hash.
- "Reset Linux" deletes the database and reloads.

## 5. Guest agent and terminals

Transport: virtio-console port 1. v86 announces every port as a console port, so the
guest sees the TTY `/dev/hvc1`, switched to raw mode. Frames are
`<type u8><channel u32><length u32><payload>` in both directions.

- **Flow control.** v86 drops host→guest bytes when no guest receive buffer is free,
  and truncates to one 4 KiB buffer. The host sends at most one ≤4 KiB chunk per free
  buffer (`virtio.queues[4].count_requests()`) and retries every 4 ms.
- **Handshake.** The host sends `SYNC` until it sees `HELLO`, and resyncs on the HELLO
  signature in case early probes were echoed before raw mode. A restart is detected by
  a new agent pid; it ends open sessions, and the desktop tells the user.
- **Sessions** (`OPEN` / `DATA` / `RESIZE` / `CLOSE`). `forkpty` as `user`, with
  initgroups and a clean environment, running `bash --login` or a given argv. Resize
  uses `TIOCSWINSZ` plus `SIGWINCH`. Close sends SIGHUP to every process in the
  session, then SIGKILL after 2 s. A 64 KiB scrollback ring per session supports
  `ATTACH`.
- **Requests.** Forwarded verbatim to `agent.py --helper` over pipes. Each runs on its
  own thread, so a slow `git status` never blocks typing. If the helper dies, pending
  requests get an error and it restarts.
- **TCP channels** (`CONNECT` 9). The agent dials `127.0.0.1:<port>` (then `::1`) inside
  Linux and relays bytes like a session. This is how previews reach servers bound to
  localhost (Flask, Vite, Jupyter), which the network card cannot.
- **Events** (`EVENT` 0x88, guest → host). Every 2 s the agent reads `/proc/net/tcp{,6}`
  and reports the listening ports, with the owning process, when the set changes.
- **Desktop socket.** `/run/ricedos/desktop.sock` takes one JSON line per `ricedos`
  command (`open`, `preview`, `notify`, `copy`, `theme`, `wallpaper`), forwards it as an
  event with the caller's uid, and returns the desktop's `REPLY` (10) line.
- **Fallback.** If the native binary is missing, `rise-init` runs `agent.py` as a full
  agent: same core protocol, slower start, no TCP channels or events.

The main thread receives terminal bytes as transferred `Uint8Array`s and writes them to
xterm.js (WebGL renderer when available). `convertEol` is off: output comes from a real
PTY.

## 6. Networking

```text
guest eth0 ─► virtio-net ─► v86 fake router (ARP, DHCP, ICMP, NTP, TCP state machine)
                              └─ GuestNetwork (net.ts) decides where each flow goes:
                                   TCP  → Wisp stream CONNECT ip:port
                                   UDP  → Wisp UDP stream (DNS to the relay host's resolver)
                                   to 192.168.86.1:53/tcp → resolver; other gateway ports → RST
                              ─► WebSocket /wisp/ ─► server/relay.mjs ─► net.connect / dgram
```

- **Modes.** *Automatic* (default) asks `/__ricedos/relay` and uses this server's relay;
  *custom relay* uses any Wisp server; *browser fetch* is v86's HTTP-only `fetch()`
  adapter; *offline* answers DNS with REFUSED and TCP with RST at once. The card is
  present in every mode (previews and fetch need the stack).
- **RicedOS extensions to Wisp v1**, used only with our own relay: a CONTINUE right after
  the remote accepted (so a refused port is a real "connection refused"), an empty DATA
  packet as half-close (the guest's FIN), and client CONTINUE 0/1 to pause and resume a
  remote while the guest still has megabytes to read. Plain Wisp servers work too.
- **Relay safety.** WebSocket upgrades must come from a page this server served (allowed
  Host, matching Origin: also stops DNS rebinding). An upgrade with no Origin is a script,
  not a page, and is accepted only from a loopback peer (the Node test harness). Private, loopback, link-local and
  CGNAT destinations are refused unless `RICEDOS_RELAY_PRIVATE=1`; then
  `192.168.86.1:<port>` also reaches `localhost:<port>` on the server.
- **Throughput.** v86's TCP sends one segment and waits for the guest's ACK; at MTU 1500
  that is ~3–4 MiB/s, enough that apt is CPU-bound. Larger MTUs stall the guest's
  receive path in v86, so the default stays.
- **apt.** `/etc/apt/sources.list` points at `archive.debian.org`; the image's package
  lists are renamed to match at boot, so installs work before `apt update`. The parsed
  lists (source cache) stay on disk; the full cache lives in `/run` (rebuilt in seconds),
  so the browser does not save 28 MB after every install. Config files the user may edit
  are installed once (`"once"` in `files.json`).

## 7. Previews of servers in Linux

`/__guest/<port>/<path>` is handled by the service worker (`public/sw.js`): it posts the
request to the desktop page (`workspace/guestBridge.ts`), the worker opens an agent TCP
channel and speaks HTTP/1.1 (`runtime/http.ts`), and the response comes back as a
synthetic `Response`. The worker also:

- routes absolute paths from a preview page (`/static/app.js`) to the same port, by the
  requesting client or its referrer, and redirects such navigations under the prefix;
- rewrites `Location` headers that point at `localhost:<port>`;
- keeps a per-port cookie jar (synthetic responses cannot set cookies);
- drops `X-Frame-Options` and CSP so the page can render in the Preview window.

Previews run in the desktop's origin: they are pages you serve from your own Linux.

## 8. Threading and performance

The emulator runs in a dedicated module worker. The desktop's blur, video and React
rendering no longer slow Linux down, and a busy guest no longer stalls the UI.

| Change | Effect on boot to agent (headless Brave) |
| --- | --- |
| Emulator on the main thread, Python agent | 25–50 s |
| Worker | ~25 s |
| Base-file LRU (720 → 107 fetches) | ~21 s |
| Setup by syscalls instead of a shell script; `python3 -S -E` | ~20 s |
| Native C agent on the critical path | **~8–9 s** |
| v2.1: network card always present, lazy journal restore | 9.8 s fresh, **6.1 s** with saved changes |

CPU utilisation for the Monitor and top bar is the emulated instruction rate relative
to the rate seen while booting. Disk activity is time spent serving 9p reads.

## 9. Plan validation list: status

| # | Component (plan §12) | Result |
| --- | --- | --- |
| 1 | Debian i386 on a 9p root | Boots Linux 6.8.12 + Debian 10.13; bash, Python 3.7, GCC 8, vim, node |
| 2 | Lazy loading | 24 files / 5.3 MB of 493 MB fetched before the desktop is ready |
| 3 | Bridge calls | All operations verified both ways in `test:browser` |
| 4 | No guest caching | `cache=none`; JS writes are visible to `cat` immediately |
| 5 | Change hook | Implemented with exact parent paths; drives the UI and the journal |
| 6 | Persistence | Atomic journal; restore verified across reloads |
| 7 | Terminal channel | Real PTYs over virtio-console; resize; 2.3 MB output; 200 KiB paste |
| 8 | Control channel | Same agent: processes, signals, sysinfo, Git, exec, live /proc |
| 9 | Speed | See TEST_RESULTS.md |
| 10 | Memory | Guest RAM selectable (256–1024 MiB). A one-hour soak test has not been run |
| 11 | Mode B fallback | Not needed |

## 10. Pinned internals

Everything that depends on v86 internals is in `src/runtime/` and typed in
`v86-internals.ts`, pinned to v86 `0.5.476+g9457e7a`: `fs9p` fields and methods,
`Inode.get_state/set_state`, `storage.load_from_server`,
`v86.yield/yield_callback/unregister_yield`, the virtio-console queues, and the fetch
network adapter (`network_adapter`, `on_tcp_connection`, `tcp_conn`, `bus.listeners`,
`TCPConnection.accept/write/close`).
Re-validate these after upgrading v86 (`npm run test:guest && npm run test:browser`).

## 11. Deployment

One Docker image serves the desktop, the Debian 9p tree and the relay from one origin
(`Dockerfile`, `railway.json`):

1. **rootfs stage** (Alpine): download WebVM's Debian 10 i386 ext2 image and run
   `tools/prepare-rootfs.sh` to produce `fs.json` and the content-addressed files.
2. **build stage** (Node): `npm ci`, copy the tree into `public/debian-9p/`, `npm run build`.
3. **runtime stage** (Node): `node server/serve.mjs` on `0.0.0.0:$PORT`.
   `RICEDOS_ALLOWED_HOSTS` defaults to Railway's `RAILWAY_PUBLIC_DOMAIN`.

The Debian tree is about 506 MB (14,736 files), well under Railway's 4 GB image limit.

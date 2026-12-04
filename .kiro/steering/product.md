---
inclusion: always
---

# Product: RicedOS v2

RicedOS is a riced Linux desktop that runs entirely in one browser tab. A real Linux
kernel (6.8.12) boots Debian 10 i386 on an emulated x86 PC (v86, x86 → WebAssembly JIT).
No server runs Linux for the user. The server only serves static files and relays the
guest's TCP/UDP traffic.

Tagline: **the browser tab is the computer.**

## Who it is for

- Developers who want a real Linux shell, compiler and package manager on any machine,
  with nothing to install (Chromebooks, locked-down laptops, workshops).
- Learners who need a Linux they can break and reset in seconds.
- Anyone who wants a portable machine: export one `.ricedos` file, import it in another
  browser, get the same Linux back.

## What makes it different

1. **One filesystem, two owners.** Linux mounts its root over virtio-9p from a tree that
   lives in JavaScript memory. Files, Code, Viewer and SQLite Studio read and write that
   same tree directly. There is no sync step and no copy.
2. **Linux drives the desktop.** `ricedos preview 8000`, `xdg-open report.pdf`,
   `ricedos notify`, `pbcopy`, `ricedos theme`, `ricedos wallpaper` all reach the
   desktop through the guest agent.
3. **Servers in Linux open in a window.** `python3 -m http.server` in the guest becomes a
   live page in Web Preview, even when it binds to `localhost`.
4. **Real networking.** `apt install`, `pip`, `git clone`, `curl https://` and DNS work
   through a Wisp relay built into the RicedOS server.
5. **Everything persists in the browser.** Changes go to an IndexedDB journal and survive
   reloads. Nothing is uploaded.

## Product rules

- **Linux owns processes, users and permissions. JavaScript owns every pixel.** Never
  fake a Linux feature in JS (no simulated `ls`, no mocked process list).
- **No number without a measurement.** Every speed, size or time in the UI, README or a
  demo comes from a run recorded in `TEST_RESULTS.md` or printed by a bench script. If it
  was not measured, it is not shown.
- **Honest empty and error states.** If Linux is not running or the relay is down, the
  UI says so. It never shows placeholder data.
- **One tab at a time.** The machine holds a Web Lock (`ricedos-rootfs-owner`). A second
  tab must be refused cleanly, never allowed to corrupt the journal.
- **Local-first privacy.** Accounts are local (PBKDF2 in sql.js). No telemetry.

## Non-goals

- 64-bit guests (v86 is 32-bit x86; v64 is tracked as a future option only).
- A graphical X11 session inside Linux. The desktop is ours, drawn in React.
- Multi-user hosting of Linux on a server.

## Hackathon context

Built for Kiroween 2026 (Devpost). Category fit: **Frankenstein** (a real kernel, an x86
emulator, WebAssembly, a React desktop and a TCP relay stitched into one app) with a
**Resurrection** angle (Debian 10, archived, runs again in a tab). The demo path is:
boot → `ricefetch` → `python3 -m http.server` → Open preview → `sudo apt install` →
export the machine file.

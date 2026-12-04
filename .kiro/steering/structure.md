---
inclusion: always
---

# Project structure

```text
src/
  App.tsx, main.tsx          desktop root; service worker registration
  LinuxRuntime.ts            the ONE API every app uses; a client of the machine worker
  runtime/                   the ONLY code that touches v86 internals (runs in the worker)
    worker.ts                worker entry; forwards state, boot log, guest events
    host.ts                  MachineHost: RPC dispatch for LinuxRuntime calls
    machine.ts               v86 construction, boot chain, agent handshake, phases
    fs.ts                    RootFS bridge on fs9p: list/stat/read/write/rename…, change feed
    journal.ts               IndexedDB journal, lazy restore, .ricedos machine files
    agent.ts                 framed protocol over virtio-console port 1, flow control
    net.ts                   GuestNetwork: virtio-net flows → Wisp streams
    http.ts                  HTTP/1.1 client over agent TCP channels (previews)
    tar.ts                   tar.gz archive and restore
    protocol.ts              main ⇄ worker message types
    v86-internals.ts         typed surface of every v86 internal we depend on
  guest/                     written into Linux before every boot (see files.json)
    rise-init                PID 1
    agent.c / agent.b64      native agent (source / compiled, base64)
    agent.py                 request helper (and full fallback agent)
    ricedos.c / .b64         `ricedos` CLI, also xdg-open, notify-send, pbcopy
    sudo.c / .b64            setuid passwordless sudo for `user`
    apt-sources.list, apt.conf, profile.sh, console.bashrc, ricefetch
  components/                React apps and windows
    shell/                   TopBar, Dock, Launcher, Overview, Notifications, BootScreen
    settings/                one file per Settings page + ui.tsx primitives
    files/                   FileIcon, QuickLook
  workspace/                 desktop state and app registry (non-visual logic)
    apps.tsx                 app registry; appIcons.ts / fileIcons.ts icon sets
    guestBridge.ts           service worker ⇄ worker bridge for /__guest/ previews
    useDesktop.ts            windows, workspaces, tiling
    usePersonalization.ts    rice presets, wallpaper, accent, graphics level
  styles/                    shell.css, files.css, settings.css
server/                      relay.mjs (Wisp), serve.mjs (production server)
public/                      sw.js, boot-manifest.json, v86/, bios/, debian-9p/ (generated)
tools/                       asset/rootfs prep, test suites, bench, Node VM harness
```

## Boundaries (enforced in review)

1. **Apps never import from `src/runtime/`.** They call `LinuxRuntime` only. The runtime
   runs in a worker; importing it into the main thread would start a second machine.
2. **`src/runtime/` never imports React** or anything from `components/` or `workspace/`.
3. **Every new v86 internal** used anywhere goes into `v86-internals.ts` first, then into
   ARCHITECTURE.md §10.
4. **New guest files** are added to `src/guest/files.json`. Use `"once": true` for config
   the user may edit (it is written only if absent).
5. **Main ⇄ worker messages** are typed in `protocol.ts`. No untyped `postMessage`.

## Naming

- React components: `PascalCase.tsx`, one exported component per file.
- Non-visual modules: `camelCase.ts`.
- Tools and tests: `kebab-case.mjs` under `tools/`; suites are `test-<area>.mjs`.
- CSS classes: kebab-case, prefixed by area (`files-…`, `settings-…`, `dock-…`).

## Docs that must stay true

- `README.md`: what a user can do, and how to run it.
- `ARCHITECTURE.md`: the system as built. Update it in the same change as the code.
- `TEST_RESULTS.md`: every number we quote, with date and method.
- `DEBUG.md`: root causes of past failures. Read it before touching the boot chain.

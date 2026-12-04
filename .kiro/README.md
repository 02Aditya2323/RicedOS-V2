# How RicedOS uses Kiro

| Folder | What it holds |
| --- | --- |
| `steering/` | Project knowledge Kiro loads on its own |
| `specs/` | Requirements, design and tasks for each subsystem |
| `hooks/` | Automatic checks that run on Kiro events |
| `settings/mcp.json` | MCP servers for this workspace |

## Steering

| File | Inclusion | Covers |
| --- | --- | --- |
| `product.md` | always | What RicedOS is, who it is for, product rules |
| `tech.md` | always | Stack, pinned versions, hard constraints, commands |
| `structure.md` | always | Folder map and module boundaries |
| `v86-runtime.md` | `src/runtime/**`, `LinuxRuntime.ts`, `sw.js` | Emulator internals, journal invariants |
| `guest-agent.md` | `src/guest/**` | Code inside Linux, wire protocol, in-VM builds |
| `networking-relay.md` | `net.ts`, `server/**` | Wisp routing and relay safety |
| `desktop-ui.md` | `components/**`, `workspace/**`, `styles/**` | UI data and styling rules |
| `testing-and-claims.md` | test tools and public docs | Live-machine tests; measured numbers only |
| `boot-troubleshooting.md` | manual (`#boot-troubleshooting`) | Known boot failures and their real causes |
| `deployment.md` | manual (`#deployment`) | What to serve and how |

## Specs

| Spec | Type | Status |
| --- | --- | --- |
| `linux-boot-runtime` | feature, design-first | built; soak test open |
| `shared-rootfs-bridge` | feature | built |
| `persistence-journal` | feature | built |
| `guest-agent-protocol` | feature, design-first | built |
| `guest-networking` | feature | built |
| `linux-desktop-integration` | feature | built |
| `kernel-loader-crash` | bugfix | fixed |
| `halloween-theme` | feature | planned |

## Hooks

| Hook | Trigger | Action |
| --- | --- | --- |
| `session-context` | SessionStart | Prints repo state, pinned v86, asset status |
| `secret-guard` | PreToolUse (write) | Blocks `.env` writes and committed secrets |
| `typecheck-on-stop` | Stop | `tsc --noEmit` when TypeScript changed |
| `relay-safety` | PostFileSave `server/relay.mjs` | Checks the relay's safety code is intact |
| `guest-binary-rebuild` | PostFileSave `src/guest/*.c` | Rebuild `.b64` inside the VM |
| `agent-protocol-sync` | PostFileSave agent files | Keep frame constants equal in C, Python, TS |
| `v86-internals-guard` | PostFileSave `src/runtime/*` | Type every v86 internal; update ARCHITECTURE §10 |
| `measured-claims` | PostFileSave public docs | Every number must be measured |
| `post-task-verify` | PostTaskExec | Run the right suite for the task's area |

Command hooks live in `hooks/bin/` and stay silent when there is nothing to report.

## MCP

`playwright` (`@playwright/mcp`, headless, isolated) lets Kiro open the desktop in a
browser, read the page and take screenshots while it works on UI tasks.

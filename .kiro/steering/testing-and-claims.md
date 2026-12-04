---
inclusion: fileMatch
fileMatchPattern: ["tools/test-*.mjs", "tools/bench-*.mjs", "README.md", "TEST_RESULTS.md", "ARCHITECTURE.md"]
---

# Tests and public claims

## Tests run the real machine

Every suite boots the real emulator: `test:guest` and `test:network` in a Node VM harness
(`tools/lib/node-vm.mjs`), `test:browser` in headless Brave/Chromium via Playwright. We do
not mock v86, the agent or Linux. A test that passes against a mock proves nothing about
this system.

| Suite | Covers |
| --- | --- |
| `test:guest` (13 checks) | PTY login, sudo, 200 KiB paste, 2.3 MB output, job control, requests, port events, TCP channels, `ricedos` CLI |
| `test:network` | eth0 setup, DNS, HTTPS, refused port, 16 MiB download, upload, inbound TCP; `APT=1` adds apt and git |
| `test:browser` (14 checks) | account, boot, terminal, bridge both ways, revision check, live Files, `/proc`, Monitor, tar, reload + journal, sudo, Web Preview, CLI → desktop, machine file |
| `test:production` | `test:browser` against `npm run build` output |

Rules:

- A new feature adds a check to the suite for its area, in the same change.
- Run each new check once against the old code and see it fail.
- A crash is reported as a crash with its error, never as a slow run.

## Claims discipline

Every number in `README.md`, `ARCHITECTURE.md`, the demo video or the Devpost page must:

1. come from a run (`bench:boot`, `GUEST_BENCH=1`, a suite), and
2. appear in `TEST_RESULTS.md` with the date, machine and method.

Say "measured on Apple Silicon, headless Brave" when that is what it was. Do not round a
range into a better single number. Do not reuse an old number after a change that could
move it; re-measure or remove it. Mark things not yet measured as such (the one-hour
memory soak, Safari and Firefox runs).

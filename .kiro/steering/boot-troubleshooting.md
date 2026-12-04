---
inclusion: manual
---

# Boot troubleshooting

Use with `#boot-troubleshooting` when Linux does not reach HELLO.

## Read the evidence first

1. Settings → System → Machine: phase, status, error, timings, fetch counts.
2. The boot log (serial ttyS0) in the boot screen.
3. `AGENT_LOG=1 npm run test:guest` prints the agent's own log.

## Known root causes (see DEBUG.md)

| Symptom | Real cause | Fix |
| --- | --- | --- |
| `RangeError: byte length of Uint16Array should be a multiple of 2` in `libv86.js` | The kernel file was a 223,935-byte GitHub HTML page, not a bzImage. `kd` is v86's kernel loader. | `npm run assets:prepare`; the manifest SHA-256 and boot-header check refuse HTML |
| Buildroot prompt appears, Debian never starts | `root=host9p` alone still runs the kernel's embedded `/init` | Our initrd overlay replaces `/init` and does `switch_root` |
| "Linux running" shown but no shell | Status was set when v86 was constructed | Phase becomes `running` only on agent HELLO |
| Agent handshake hangs | Early SYNC probes echoed before raw mode | Host resends SYNC and resyncs on the HELLO signature |
| Boot slow, hundreds of fetches | v86 drops file bytes on close | 160 MB base-file LRU in front of `load_from_server` |
| Second tab breaks the machine | Two writers on one journal | Web Lock `ricedos-rootfs-owner` |

## Rules while debugging

- Do not guess from the exception text. Map minified v86 names to upstream source first.
- Check the asset bytes (`file`, size, SHA-256) before changing RAM, sound or flags.
- Write the confirmed root cause into `DEBUG.md` before closing the issue.

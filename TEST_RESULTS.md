# Test results

Measured on 29 November 2026 on the development Mac (Apple Silicon) with headless Brave,
unless noted. These are live emulator runs, not mocks.

## Suites

`npm run test:guest`: the real VM booted in Node, talking to the guest agent. All pass:

- PTY login shell as `user` with a controlling TTY; resize reaches the PTY (`stty size`)
- passwordless `sudo` (`id -u` = 0) and `sudo -u user`
- a 200 KiB paste through flow control arrives intact (`wc -c`)
- 2.3 MB of output streams back
- independent sessions with their own cwd and job control; Ctrl+C stops only the foreground job
- requests: sysinfo, process list, exec (`python3 -c`), Git reported missing
- closing a session kills its background jobs; exit status is reported
- vim (alternate screen) runs, edits and quits

`npm run test:browser` and `npm run test:production`: the full desktop. All pass in dev
and production builds:

- first visit: local account, boot, terminal attached
- keyboard input reaches bash (`user@ricedos:/dev/pts/N`)
- a file written by the desktop runs in Python in the guest
- the editor refuses to overwrite a file changed by bash (revision check)
- Files lists home and refreshes live when bash creates a folder
- `/proc/version` and `/proc` listing through the agent
- System Monitor process list includes bash and the agent
- tar.gz archive and restore round trip
- reload: journal restored; files written by bash and by the desktop survive
- `sudo` from the desktop terminal

Also checked by hand in a real (GPU) Brave window: boot screen, desktop, Files at
`/proc`, System Monitor, Settings → System (Machine, storage, network), Code with live
explorer updates, and guest networking in fetch mode (`curl http://httpbin.org/get` from
the VM).

## Boot performance (production build)

| Measure | Value |
| --- | --- |
| Cold boot to a usable desktop (agent ready) | 8.7–8.9 s |
| Reboot with restored changes | 6.3–7.0 s |
| Same, real Brave window (Settings → Machine) | 7.2 s |
| Boot assets (kernel, BIOS, WASM, initrd, fs.json), verified | 13.5 MB |
| Debian files fetched before ready | 24 files, 5.3 MB (of 14,735 files, 493 MB) |

Guest timeline (Node harness, guest uptime): kernel init done 5.1 s, initramfs + 9p +
`switch_root` ~2 s, native agent HELLO ~5–7 s.

## Guest speed (once booted, browser)

| Command | Time |
| --- | --- |
| `true` | 3 ms |
| `sed -n 1p /etc/passwd` | 88 ms |
| `python3 -S -E -c pass` | 1.7 s |
| `cat /usr/bin/python3.7 > /dev/null` (4 MB) | 0.38 s |
| `ls -R /usr/lib/python3.7` | 0.41 s |

## How the numbers were taken

`npm run bench:boot -- prod 3` prints time to agent, fetch counts and cache hits.
`GUEST_BENCH=1` adds the per-command timings above, and `AGENT_LOG=1` prints the
agent's own log. Dev-server numbers are slower on the first run while Vite transforms
modules.

## Not yet measured

One-hour memory soak, comparison against the CheerpX build on the same machine, and
Safari/Firefox runs.

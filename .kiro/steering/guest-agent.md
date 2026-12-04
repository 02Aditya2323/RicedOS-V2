---
inclusion: fileMatch
fileMatchPattern: ["src/guest/**", "tools/build-guest.mjs", "tools/lib/**", "tools/guest/**"]
---

# Working on code that runs inside Linux

Files in `src/guest/` are written into the Linux tree before every boot, as listed in
`src/guest/files.json`. They run on an emulated Pentium-III-class CPU.

## Performance rules

- **Avoid fork+exec on the boot path.** Each one costs 100–400 ms. The agent sets up
  mounts, hostname, accounts, `lo` and `eth0` with syscalls and ioctls, then says HELLO.
  Do not add `system()`, `popen()` or a shell script before HELLO.
- **Start Python late.** `agent.py --helper` starts after HELLO, with `python3 -S -E`
  (startup is ~1.7 s).
- **One thread per request.** A slow `git status` must never block terminal input.

## Wire protocol (virtio-console port 1, `/dev/hvc1` in raw mode)

Frame: `<type u8><channel u32><length u32><payload>`.

| Host → guest | Value | Guest → host | Value |
| --- | --- | --- | --- |
| OPEN | 1 | HELLO | 0x80 |
| DATA | 2 | OUTPUT | 0x82 |
| RESIZE | 3 | OPENED | 0x83 |
| CLOSE | 4 | EXIT | 0x84 |
| REQUEST | 5 | RESPONSE | 0x85 |
| ATTACH | 6 | PONG | 0x86 |
| PING | 7 | EVENT | 0x88 |
| SYNC | 8 | CREDIT | 0x81 (reserved) |
| CONNECT | 9 | LOG | 0x87 (reserved) |
| REPLY | 10 | | |

The constants exist in `agent.c`, `agent.py` and `src/runtime/agent.ts`. **Change all
three together** or the handshake fails silently.

## Binaries are built in the VM

`agent.c`, `ricedos.c` and `sudo.c` are compiled by GCC 8 **inside** Debian i386 by
`npm run guest:build`, which writes `agent.b64`, `ricedos.b64`, `sudo.b64`. A `.c` change
without a rebuilt `.b64` ships the old binary. Commit each `.c` with its `.b64`.

## Security in the guest

- `sudo` is setuid root and passwordless for the single user `user`. Keep it minimal:
  no environment passthrough beyond what `sudo.c` already allows.
- The desktop socket `/run/ricedos/desktop.sock` forwards the caller's uid with each
  command. The desktop decides; the guest never assumes it is trusted.

## Fallback

If the native agent is missing, `rise-init` runs `agent.py` as the full agent: same core
protocol, slower start, no TCP channels or events. Keep the fallback working.

## Verify

```sh
npm run guest:build       # only if a .c file changed
npm run test:guest        # 13 checks against the real VM
```

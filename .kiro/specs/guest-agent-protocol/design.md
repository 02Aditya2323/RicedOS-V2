# Design Document: Guest Agent Protocol

## Overview

The guest agent is the only process in Linux that talks to the desktop. It runs as
`ricedos-agent` (C) under PID 1 and speaks a framed binary protocol over virtio-console
port 1, which the guest sees as `/dev/hvc1`. Over one link it carries terminal sessions
(real PTYs), JSON requests (processes, Git, sysinfo, live `/proc`), TCP channels into
Linux (for previews), and events from Linux (listening ports, `ricedos` commands).

This spec is design-first: the frame format and flow control were dictated by what v86's
virtio-console actually does, which was measured before any requirement was written.

## Architecture

```mermaid
graph LR
    subgraph Machine worker
        AC[AgentClient agent.ts] -- frames, ≤4 KiB per free buffer --> VC[v86 virtio-console port 1]
    end
    subgraph Linux
        VC --> HVC["/dev/hvc1 in raw mode"]
        HVC --> AG[ricedos-agent C]
        AG -- forkpty as user --> PTY[bash --login sessions]
        AG -- pipes, one thread per request --> PY[agent.py --helper]
        AG -- dial 127.0.0.1 / ::1 --> SRV[servers in Linux]
        AG -- every 2 s reads --> NET["/proc/net/tcp and tcp6"]
        CLI[ricedos CLI] -- JSON line --> SOCK["/run/ricedos/desktop.sock"] --> AG
    end
```

```mermaid
sequenceDiagram
    participant H as Host (agent.ts)
    participant A as ricedos-agent
    H->>A: SYNC (repeated)
    A-->>H: HELLO with agent pid
    H->>A: OPEN ch=5 cols, rows, cwd, argv
    A-->>H: OPENED ch=5 pid
    H->>A: DATA ch=5 "ls\r"
    A-->>H: OUTPUT ch=5 bytes
    H->>A: RESIZE ch=5 cols,rows
    H->>A: CLOSE ch=5
    A-->>H: EXIT ch=5 status
```

### Key Design Decisions

1. **One TTY, framed.** v86 announces every virtio-console port as a console, so the guest
   gets a TTY, not a raw char device. The agent switches it to raw mode; frames carry
   their own length.
2. **Host-side flow control.** v86 drops host→guest bytes when no guest receive buffer is
   free and truncates to one 4 KiB buffer. The host sends at most one ≤4 KiB chunk per free
   buffer (`virtio.queues[4].count_requests()`), retrying every 4 ms. Verified with a
   200 KiB paste.
3. **C on the critical path, Python for breadth.** The C agent handles boot setup, PTYs,
   TCP and events. Requests that need breadth (Git, process tables) go to
   `agent.py --helper` over pipes, one thread each, so a slow `git status` never blocks typing.
4. **Resync on HELLO signature.** Early SYNC probes can be echoed by the TTY before raw
   mode. The host keeps sending SYNC and scans for the HELLO signature.
5. **Restart detection by pid.** A new pid in HELLO means the agent restarted; all
   sessions are ended and the user is told.

## Components and Interfaces

### Frame

`<type u8><channel u32 LE><length u32 LE><payload>` (header 9 bytes).

| Host → guest | | Guest → host | |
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

### Sessions

`forkpty` as `user` with `initgroups` and a clean environment, running `bash --login` or
the given argv. RESIZE uses `TIOCSWINSZ` + `SIGWINCH`. CLOSE sends SIGHUP to the session's
processes, then SIGKILL after 2 s. A 64 KiB scrollback ring per session supports ATTACH.

### Requests (`agent.py operation()`)

`live-list`, `live-read` (≤2 MiB), `processes`, `process-signal`, `sysinfo`, `exec`,
`net-up`, `sync`, and `git-*` operations. If the helper dies, pending requests get an
error and it restarts.

### TCP channels

CONNECT carries a port. The agent dials `127.0.0.1:<port>`, then `::1`, and relays bytes
like a session. A refused port returns an error at once.

### Events (EVENT 0x88)

- `ports`: every 2 s the agent parses `/proc/net/tcp{,6}` for LISTEN sockets (state 0x0A)
  and reports the set, with the owning process, when it changes.
- `cli`: one JSON line from `/run/ricedos/desktop.sock` with the caller's uid; the
  desktop answers with REPLY (10), which the agent returns to the CLI.

## Data Models

```ts
type GuestEvent =
  | { type: "ports"; ports: GuestPort[] }
  | { type: "cli"; id: number; uid: number; request: { cmd: string; cwd: string; args: string[]; stdin?: string } };
interface SpawnOptions { cols: number; rows: number; cwd: string; user?: string; command?: string[] }
interface ExitInfo { status: number; error?: string }
```

## Correctness Properties

### Property 1: No byte is lost host → guest

*For any* input of any size sent to a session, the bytes read by the PTY equal the bytes sent, in order.

**Validates: Requirements 2.1, 2.2**

### Property 2: Sessions are independent

*For any* two sessions, a signal, cwd change or exit in one does not affect the other.

**Validates: Requirements 3.3, 3.4**

### Property 3: Close leaves no orphans

*For any* session closed by the host, no process from that session remains 2 s after SIGKILL.

**Validates: Requirements 3.5**

### Property 4: Slow requests never block terminals

*For any* request in flight, terminal OUTPUT keeps flowing.

**Validates: Requirements 4.2**

### Property 5: Port events match the kernel

*For any* change in listening TCP sockets, a `ports` event with the new set arrives within one 2 s scan.

**Validates: Requirements 6.1**

## Error Handling

- Unknown frame type: ignored and logged (`AGENT_LOG=1`).
- Helper crash: pending requests fail with an error, helper restarts.
- Agent restart: host ends sessions, desktop notifies.
- CLI with no desktop answer: the CLI exits non-zero with the desktop's message.

## Testing Strategy

`npm run test:guest` (13 checks, real VM in Node): PTY login shell with controlling TTY;
resize reaches `stty size`; sudo; 200 KiB paste; 2.3 MB output; independent sessions and
job control; requests; close kills background jobs; vim runs; ports announced with owner;
HTTP over a TCP channel to a localhost-only server; closed port refused; `ricedos notify`,
`xdg-open`, `pbcopy`, `notify-send` reach the host with reply and exit status.

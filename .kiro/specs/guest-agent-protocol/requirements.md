# Requirements Document

## Introduction

This document specifies the Guest Agent Protocol: the single link between the RicedOS
desktop and the Linux guest. It carries terminal sessions, JSON requests, TCP channels
into Linux and events from Linux, over virtio-console port 1.

## Glossary

- **Agent**: `ricedos-agent`, the native C program started by `rise-init` (`src/guest/agent.c`).
- **Helper**: `agent.py --helper`, which answers JSON requests for the Agent.
- **Host**: `AgentClient` in `src/runtime/agent.ts`, inside the machine worker.
- **Frame**: `<type u8><channel u32><length u32><payload>`.
- **Session**: a PTY running a login shell or a given command as `user`.
- **TCP_Channel**: a byte stream from the Host to a TCP port inside Linux.
- **Desktop_Socket**: `/run/ricedos/desktop.sock`, used by the `ricedos` CLI.

## Requirements

### Requirement 1: Handshake

**User Story:** As a user, I want the terminal to connect reliably on every boot, so that I never see a dead shell.

#### Acceptance Criteria

1. WHILE no HELLO has been received, THE Host SHALL send SYNC frames repeatedly.
2. WHEN the Agent has finished system setup, THE Agent SHALL send HELLO with its pid.
3. WHEN the Host finds the HELLO signature in the stream, THE Host SHALL resynchronise frame parsing at that point.
4. WHEN a HELLO arrives with a new pid, THE Host SHALL end all open Sessions and report an agent restart.

### Requirement 2: Flow control

**User Story:** As a user, I want large pastes to arrive intact, so that I can paste a script into vim.

#### Acceptance Criteria

1. THE Host SHALL send at most one chunk of at most 4 KiB per free guest receive buffer.
2. WHILE no guest receive buffer is free, THE Host SHALL retry every 4 ms.

### Requirement 3: Terminal sessions

**User Story:** As a user, I want real terminals with job control, so that vim, htop and Ctrl+C behave as on a real machine.

#### Acceptance Criteria

1. WHEN the Host sends OPEN, THE Agent SHALL start a Session with `forkpty` as `user`, with initgroups and a clean environment, running `bash --login` or the given argv.
2. WHEN the Host sends RESIZE, THE Agent SHALL set the window size with TIOCSWINSZ and send SIGWINCH.
3. THE Agent SHALL support any number of concurrent Sessions, each with its own cwd and job control.
4. WHEN the user presses Ctrl+C, THE Session SHALL stop only its foreground job.
5. WHEN the Host sends CLOSE, THE Agent SHALL send SIGHUP to every process in the Session, then SIGKILL after 2 seconds, and report EXIT with the status.
6. THE Agent SHALL keep a 64 KiB scrollback per Session and replay it on ATTACH.

### Requirement 4: Requests

**User Story:** As a user, I want System Monitor, Git and `/proc` browsing to work, so that the desktop shows what Linux knows.

#### Acceptance Criteria

1. WHEN the Host sends REQUEST, THE Agent SHALL forward it to the Helper and return RESPONSE on the same channel.
2. THE Agent SHALL handle each request on its own thread so that Sessions are never blocked.
3. THE Helper SHALL support `live-list`, `live-read`, `processes`, `process-signal`, `sysinfo`, `exec`, `net-up`, `sync` and `git-*` operations.
4. IF the Helper exits, THEN THE Agent SHALL fail pending requests with an error and restart the Helper.

### Requirement 5: TCP channels

**User Story:** As a developer, I want previews of servers bound to localhost, so that Flask and Vite dev servers work without changing their bind address.

#### Acceptance Criteria

1. WHEN the Host sends CONNECT with a port, THE Agent SHALL dial `127.0.0.1:<port>`, then `::1:<port>`, inside Linux.
2. WHEN the dial succeeds, THE Agent SHALL relay bytes in both directions as on a Session.
3. IF the port is closed, THEN THE Agent SHALL report the refusal at once.

### Requirement 6: Events

**User Story:** As a user, I want the desktop to notice when I start a server, so that it can offer a preview.

#### Acceptance Criteria

1. THE Agent SHALL read `/proc/net/tcp` and `/proc/net/tcp6` every 2 seconds and send a `ports` EVENT with the owning process whenever the set of listening ports changes.
2. WHEN a `ricedos` command writes a JSON line to the Desktop_Socket, THE Agent SHALL send a `cli` EVENT with the caller's uid.
3. WHEN the Host sends REPLY for a `cli` EVENT, THE Agent SHALL return the reply line and exit status to the CLI.

### Requirement 7: Fallback

**User Story:** As a developer, I want Linux to stay usable if the native agent is missing, so that a bad build is recoverable.

#### Acceptance Criteria

1. IF the native Agent binary is missing, THEN `rise-init` SHALL run `agent.py` as the full agent with the same core protocol (sessions and requests).

# Requirements Document

## Introduction

This document specifies Guest Networking: how Linux in the tab reaches the internet.
Linux has a virtio network card. Its packets go to a small router in the browser
(`src/runtime/net.ts`), which sends TCP and UDP flows through a Wisp relay built into the
RicedOS server (`server/relay.mjs`, same origin, `/wisp/`). This makes `apt install`,
`pip`, `git clone`, `curl https://`, `ssh` and DNS work with no setup.

## Glossary

- **Guest_Network**: the router in `src/runtime/net.ts` that maps guest flows to Wisp streams.
- **Relay**: the Wisp v1 server in `server/relay.mjs`.
- **Wisp**: a protocol that multiplexes TCP and UDP streams over one WebSocket.
- **Gateway**: the guest's router and DNS address, `192.168.86.1`.
- **Mode**: `auto`, `relay` (custom URL), `fetch` (HTTP only) or `off`.
- **Private_Destination**: a private, loopback, link-local or CGNAT address.

## Requirements

### Requirement 1: Guest address setup

**User Story:** As a user, I want networking to work the moment Linux boots, so that I can `apt install` without configuring anything.

#### Acceptance Criteria

1. THE agent SHALL configure `eth0` as `192.168.86.100/24` with a default route and DNS via the Gateway, using ioctls and no `ip` processes.
2. THE network card SHALL be present in every Mode, because previews and fetch need the stack.

### Requirement 2: Flow routing

**User Story:** As a user, I want TCP and DNS to work like on a real network, so that normal tools just work.

#### Acceptance Criteria

1. WHEN the guest opens a TCP connection to a public address, THE Guest_Network SHALL open a Wisp TCP stream to that address and port.
2. WHEN the guest sends UDP, THE Guest_Network SHALL open a Wisp UDP stream; DNS to the Gateway SHALL go to the Relay host's resolver.
3. WHEN the guest connects to the Gateway on TCP port 53, THE Guest_Network SHALL answer as a resolver; other Gateway ports SHALL be reset.
4. WHERE Mode is `off`, THE Guest_Network SHALL answer DNS with REFUSED and TCP with RST at once.
5. WHERE Mode is `fetch`, THE runtime SHALL use v86's HTTP-only fetch adapter.

### Requirement 3: Correct TCP semantics

**User Story:** As a developer, I want "connection refused" to mean refused, so that tools fail fast and clearly.

#### Acceptance Criteria

1. WHEN the remote accepts, THE Relay SHALL send CONTINUE immediately, so the guest completes its handshake only for real connections.
2. IF the remote refuses, THEN THE guest SHALL see "Connection refused".
3. WHEN the guest half-closes (FIN), THE Guest_Network SHALL send an empty DATA packet that THE Relay treats as half-close.
4. WHILE more than 4 MiB is buffered for the guest, THE Guest_Network SHALL pause the remote with CONTINUE 0, and resume with CONTINUE 1 below 1 MiB.
5. THE Guest_Network SHALL keep working with plain Wisp v1 servers that lack these extensions.

### Requirement 4: Relay safety

**User Story:** As the operator of a public RicedOS server, I want the relay to not become an open proxy into my network, so that hosting it is safe.

#### Acceptance Criteria

1. WHEN a WebSocket upgrade arrives, THE Relay SHALL accept it only if the Host is in the allowed set and, when an Origin header is present, the Origin's host equals the Host.
2. IF an upgrade has no Origin header and its TCP peer is not a loopback address, THEN THE Relay SHALL refuse it.
3. IF a stream targets a Private_Destination, THEN THE Relay SHALL refuse it unless `RICEDOS_RELAY_PRIVATE=1`.
4. WHERE `RICEDOS_RELAY_PRIVATE=1`, THE Relay SHALL map `192.168.86.1:<port>` to `localhost:<port>` on the server.

### Requirement 5: Status

**User Story:** As a user, I want to see whether Linux is online, so that I know why a download fails.

#### Acceptance Criteria

1. THE desktop SHALL show Mode, relay state and traffic in Settings → Network.
2. THE desktop SHALL let the user choose another relay, fetch, or offline.

### Requirement 6: apt works out of the box

**User Story:** As a user, I want `sudo apt install git` to work on first boot, so that I do not need to know Debian 10 is archived.

#### Acceptance Criteria

1. THE image SHALL point `/etc/apt/sources.list` at `archive.debian.org`.
2. THE agent SHALL rename the image's package lists to match, so installs work before `apt update`.
3. THE full apt cache SHALL live in `/run` so it is not journaled.

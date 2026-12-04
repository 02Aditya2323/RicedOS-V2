# Implementation Plan: Guest Networking

## Overview

Bring up the guest NIC, route flows over Wisp, build the relay into the server, then fix
TCP semantics and lock the relay down.

## Tasks

- [x] 1. Guest interface
  - [x] 1.1 Configure `lo` and `eth0` by ioctl in the native agent (192.168.86.100/24, gw/DNS .1)
    - _Requirements: 1.1_
  - [x] 1.2 Always attach the network card, in every mode
    - _Requirements: 1.2_

- [x] 2. Relay
  - [x] 2.1 `server/relay.mjs`: Wisp v1 over `ws`, TCP via `net.connect`, UDP via `dgram`
    - _Requirements: 2.1, 2.2_
  - [x] 2.2 Mount at `/wisp/` in the Vite plugin (dev/preview) and in `server/serve.mjs`
  - [x] 2.3 Host/Origin check; private-destination refusal; `RICEDOS_RELAY_PRIVATE` switch
    - _Requirements: 4.1, 4.3, 4.4_
  - [x] 2.4 Refuse upgrades with no Origin unless the peer is loopback (`isLoopbackPeer`)
    - Checked: a LAN peer with no Origin is refused (403); the old code accepted it
    - _Requirements: 4.2_

- [x] 3. Guest router (`src/runtime/net.ts`)
  - [x] 3.1 Map TCP flows to Wisp CONNECT; UDP to UDP streams; gateway DNS to resolver; other gateway ports RST
    - _Requirements: 2.1, 2.2, 2.3_
  - [x] 3.2 Modes `auto`, `relay`, `fetch`, `off`
    - _Requirements: 2.4, 2.5_
  - [x] 3.3 Extensions: CONTINUE on accept, empty DATA as half-close, CONTINUE 0/1 backpressure
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [x] 3.4 Fall back to plain Wisp behaviour with third-party relays
    - _Requirements: 3.5_

- [x] 4. Desktop
  - [x] 4.1 Settings → Network: mode, relay, traffic
    - _Requirements: 5.1, 5.2_

- [x] 5. apt
  - [x] 5.1 `apt-sources.list` → archive.debian.org; rename shipped lists at boot; cache in `/run`
    - _Requirements: 6.1, 6.2, 6.3_

- [x] 6. Checkpoint
  - [x] 6.1 `tools/test-network.mjs`; all checks pass; numbers recorded in `TEST_RESULTS.md`

- [ ]* 7. Measure throughput with a larger receive window
  - Only if v86's receive path is fixed upstream; keep MTU 1500 until then

# Design Document: Guest Networking

## Overview

v86 ships a fake router (ARP, DHCP, ICMP, NTP and a TCP state machine) on top of its
virtio-net card. RicedOS keeps that router and replaces where flows go: `GuestNetwork`
in `net.ts` maps each guest TCP or UDP flow to a Wisp stream on one WebSocket to the
RicedOS server, which opens the real socket.

## Architecture

```mermaid
graph LR
    G[guest eth0 192.168.86.100] --> VN[virtio-net]
    VN --> FR[v86 fake router: ARP, DHCP, ICMP, NTP, TCP]
    FR --> GN[GuestNetwork net.ts]
    GN -- "TCP: Wisp CONNECT ip:port" --> WS[(WebSocket /wisp/)]
    GN -- "UDP: Wisp UDP stream" --> WS
    GN -- "192.168.86.1:53/tcp" --> DNS[built-in resolver]
    WS --> RL[server/relay.mjs]
    RL -- net.connect --> I[(internet)]
    RL -- dgram --> I
```

### Key Design Decisions

1. **Same-origin relay.** The relay is part of the server that serves the desktop
   (`/wisp/`), so `auto` mode needs no configuration and no CORS.
2. **Wisp, with small extensions.** Wisp v1 multiplexes streams on one socket. Three
   extensions fix TCP semantics (real refusals, half-close, backpressure) and are used
   only with our relay.
3. **Origin + Host check instead of auth.** Browsers always send Origin, so other sites
   cannot open the relay, and DNS rebinding fails the Host check. Clients without
   Origin are accepted only from loopback (the Node test harness), so a public host is
   not a free proxy for scripts that skip the header.
4. **Default MTU 1500.** v86 sends one segment and waits for the ACK, giving ~3–4 MiB/s.
   Larger MTUs stall v86's receive path; measured, so the default stays.

## Components and Interfaces

- `GuestNetwork` (`net.ts`): `WISP = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4 }`,
  stream types `TCP = 1`, `UDP = 2`; `PAUSE_ABOVE = 4 MiB`, `RESUME_BELOW = 1 MiB`.
- `attachRelay(server, { log })` (`relay.mjs`): upgrades `/wisp/`, returns a middleware
  for `/__ricedos/relay` discovery. Used by the Vite plugin in dev and by `serve.mjs`.
- `workspace/network.ts`: `NetworkSettings { mode, relayUrl, corsProxy }`, validated;
  legacy mode `wisp` maps to `relay`.

## Data Models

```ts
// Settings (workspace/network.ts): "auto" | "relay" | "fetch" | "off"
// Runtime (net.ts), after "auto" resolves to this server's relay:
type NetMode = "off" | "fetch" | "relay";
interface NetStatus {
  mode: NetMode; state: "off" | "connecting" | "online" | "offline";
  relay: string; address: string; error: string;
  bytesIn: number; bytesOut: number; connections: number; dnsQueries: number;
}
```

## Correctness Properties

### Property 1: Refusal is faithful

*For any* closed remote port, the guest's `connect()` fails with ECONNREFUSED and never sees an established connection.

**Validates: Requirements 3.1, 3.2**

### Property 2: Bytes are delivered in order and complete

*For any* download, the bytes the guest receives equal the bytes the remote sent.

**Validates: Requirements 2.1, 3.4**

### Property 3: The relay never reaches private networks by default

*For any* destination in a private, loopback, link-local or CGNAT range, and `RICEDOS_RELAY_PRIVATE` unset, the stream is refused.

**Validates: Requirements 4.3**

### Property 4: Foreign pages cannot use the relay

*For any* WebSocket upgrade that carries an Origin whose host differs from the request's Host, or whose Host is not allowed, the upgrade is rejected. Requests with no Origin are accepted only from a loopback peer.

**Validates: Requirements 4.1, 4.2**

## Error Handling

Relay down: `auto` mode reports the relay state in Settings → Network and the guest sees
timeouts, not silent hangs. Offline mode answers at once (REFUSED, RST).

## Testing Strategy

`npm run test:network` (real VM + local relay): eth0/lo setup with no `ip` processes; DNS
0.5 s; `curl https://example.com` TLS 1.6–1.8 s; refused port in 0.5 s; 16 MiB download
3.3–3.9 MiB/s; 4 MB upload 0.7–1.4 s; desktop → guest TCP. `APT=1`: apt install from
shipped lists, `apt-get update` 39 s, `apt-get install git` 96 s, `git clone --depth 1` 4.6 s.

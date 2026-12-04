---
inclusion: fileMatch
fileMatchPattern: ["src/runtime/net.ts", "src/runtime/http.ts", "server/**", "src/workspace/network.ts", "src/components/settings/NetworkPage.tsx", "tools/test-network.mjs"]
---

# Guest networking and the Wisp relay

```text
guest eth0 → virtio-net → v86 fake router (ARP, DHCP, ICMP, NTP, TCP state machine)
  → GuestNetwork (net.ts): TCP → Wisp CONNECT ip:port, UDP → Wisp UDP stream
  → WebSocket /wisp/ → server/relay.mjs → net.connect / dgram
```

Guest addressing is fixed: `192.168.86.100/24`, gateway and DNS `192.168.86.1`.

## The relay is an open TCP proxy. Treat it as security code.

These checks in `relay.mjs` must never be removed or weakened:

1. **Host and Origin check** (`hostAllowed`). The Host must be in the allowed set
   (`localhost`, loopback, `RICEDOS_ALLOWED_HOSTS`). When an Origin header is present it
   must equal that Host, which blocks other sites and DNS rebinding. A request with **no**
   Origin is a script, not a browser, and is accepted only from a loopback peer
   (`isLoopbackPeer`: the Node test harness, local tools). A script can still forge an
   Origin header, so the relay is not authenticated: keep the private-destination block.
2. **No private destinations.** Private, loopback, link-local and CGNAT addresses are
   refused unless `RICEDOS_RELAY_PRIVATE=1` (development only; never in a deployment).
3. **No logging of payloads.** Log connection metadata only.

## Modes (`workspace/network.ts`)

`auto` (default: ask `/__ricedos/relay`, use this server), `relay` (custom Wisp URL),
`fetch` (v86's HTTP-only adapter), `off` (DNS REFUSED, TCP RST at once). The network card
is present in every mode because previews and fetch need the stack. The old mode name
`wisp` maps to `relay`.

## RicedOS extensions to Wisp v1 (our relay only)

- CONTINUE right after the remote accepts, so a refused port is a real "connection refused".
- An empty DATA packet is a half-close (the guest's FIN).
- Client CONTINUE 0/1 pauses and resumes a remote (`PAUSE_ABOVE` 4 MiB,
  `RESUME_BELOW` 1 MiB). Plain Wisp servers must keep working without these.

## Known limit

v86's TCP sends one segment and waits for the ACK, so throughput is ~3–4 MiB/s at MTU 1500.
Larger MTUs stall v86's receive path. Do not raise the MTU.

## Verify

```sh
npm run test:network          # DNS, HTTPS, throughput, refused port, inbound TCP
APT=1 npm run test:network    # adds apt-get update/install and git clone (slow)
```

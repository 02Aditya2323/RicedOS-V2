---
inclusion: manual
---

# Deployment

Use with `#deployment`.

## What has to be served

| Part | Size | Needs |
| --- | --- | --- |
| `dist/` app (Vite build) | small | `Cross-Origin-Opener-Policy: same-origin` on every page |
| `public/debian-9p/` (copied into `dist/`) | ~14,700 files, ~506 MB | long cache lifetime; content-addressed names never change |
| Wisp relay `/wisp/` | — | WebSocket upgrades on the **same origin** for `auto` mode |

`npm run build && npm run serve` serves all three from one Node process. That is the
simplest complete deployment: one container, one origin, no CORS.

## Configuration

- `PORT`, `HOST` (bind address; `0.0.0.0` inside a container).
- `RICEDOS_ALLOWED_HOSTS`: the public hostname(s) for the Host/Origin check.
- Never set `RICEDOS_RELAY_PRIVATE=1` on a public host: it would let visitors reach the
  host's private network.

## Split deployment

A static host (CDN) can serve `dist/` and `debian-9p/` if it sets the COOP header. Then the
relay runs elsewhere and the user sets its `wss://` URL in Settings → Network, or Linux
stays offline. Watch per-file size limits on static hosts: two base files exceed 25 MiB.

## Before a demo

- Open the site once to wake a sleeping free instance and warm the service worker cache.
- Run `npm run test:production` locally against the same build.

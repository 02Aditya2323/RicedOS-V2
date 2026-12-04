# Design Document: Linux ⇄ Desktop Integration

## Overview

Two paths connect Linux to the desktop beyond files and terminals:

1. **Linux → desktop**: the `ricedos` CLI writes one JSON line to
   `/run/ricedos/desktop.sock`; the agent forwards it as a `cli` event; `App.tsx` handles
   it and replies.
2. **Desktop → Linux servers**: the service worker turns `/__guest/<port>/…` requests
   into HTTP over an agent TCP channel.

The desktop apps then use these paths and the shared RootFS.

## Architecture

```mermaid
sequenceDiagram
    participant B as bash in Linux
    participant C as ricedos CLI
    participant A as ricedos-agent
    participant W as Machine worker
    participant D as Desktop App.tsx
    B->>C: xdg-open report.pdf
    C->>A: JSON line on desktop.sock
    A->>W: EVENT cli with uid
    W->>D: guest-event
    D->>D: open Viewer on /home/user/report.pdf
    D->>W: reply ok
    W->>A: REPLY
    A->>C: reply line and status
    C-->>B: exit 0
```

```mermaid
sequenceDiagram
    participant P as Preview iframe
    participant S as Service worker sw.js
    participant G as guestBridge.ts
    participant W as Machine worker http.ts
    participant A as agent TCP channel
    participant F as Flask on 127.0.0.1:5000
    P->>S: GET /__guest/5000/
    S->>G: postMessage request
    G->>W: guest HTTP request
    W->>A: CONNECT 5000
    A->>F: TCP connect
    W->>F: HTTP/1.1 request bytes
    F-->>W: response bytes
    W-->>G: status, headers, body
    G-->>S: response
    S-->>P: synthetic Response without XFO and CSP
```

### Key Design Decisions

1. **The CLI is a tiny C binary**, not a script: each exec on the emulated CPU costs
   100–400 ms, and Python would add ~1.7 s per call.
2. **The desktop decides.** The guest sends a request with the caller's uid; the desktop
   chooses what to open and replies. Linux cannot make the desktop do anything outside
   the six commands.
3. **Previews via agent TCP, not the NIC.** A server bound to `127.0.0.1` is unreachable
   from the virtual NIC; the agent dials it from inside Linux.
4. **Same origin.** Previews run in the desktop's origin; they are pages served from the
   user's own Linux. Absolute paths are mapped back to the port by client or referrer.
5. **Per-port cookie jar**, because a synthetic `Response` cannot set cookies.

## Components and Interfaces

- `src/guest/ricedos.c`: commands `open`, `preview`, `notify`, `copy`, `theme`,
  `wallpaper`; argv[0] aliases `xdg-open`, `sensible-browser`, `www-browser`
  (→ open), `notify-send` (→ notify), `pbcopy` (→ copy). Relative paths are made
  absolute against the caller's cwd; URLs pass through.
- `App.tsx` guest-event handler: one `case` per command.
- `public/sw.js`: `/__guest/<port>/` routing, Location rewrite, cookie jar, header strip,
  plus the Debian base-file cache.
- `workspace/guestBridge.ts`, `runtime/http.ts`: HTTP/1.1 client over a TCP channel.
- `PreviewApp.tsx`, `SoftwareApp.tsx` (with `workspace/catalog.ts`), `DatabaseApp.tsx`
  (sql.js engine shared with `localAccount.ts`), `ViewerApp.tsx`, `FileManager.tsx` with
  `files/QuickLook.tsx`.

## Data Models

```ts
type GuestEvent = { type: "cli"; id: number; uid: number;
  request: { cmd: "open" | "preview" | "notify" | "copy" | "theme" | "wallpaper"; cwd: string; args: string[]; stdin?: string } };
interface GuestRequest  { method: string; path: string; headers: [string, string][]; body?: Uint8Array }   // port travels with the call
interface GuestResponse { status: number; statusText: string; headers: [string, string][]; body: Uint8Array }  // ≤ 128 MiB
```

## Correctness Properties

### Property 1: Every CLI call gets an answer

*For any* `ricedos` command, the CLI exits with the desktop's status and prints its reply; it never hangs when the desktop is up.

**Validates: Requirements 1.8**

### Property 2: Preview fidelity

*For any* HTTP response from a server in Linux, the Preview window receives the same status and body, with only `X-Frame-Options`, CSP and `Location` changed.

**Validates: Requirements 2.2, 2.5, 2.7**

### Property 3: Absolute assets stay on their port

*For any* request from a preview page for an absolute path, the request reaches the same guest port as the page.

**Validates: Requirements 2.4**

## Error Handling

- Desktop not ready: the CLI prints the error and exits non-zero.
- Closed port: Web Preview shows "nothing is listening on port N" from the refused channel.
- apt failure: Software shows apt's own output and exit status.

## Testing Strategy

`npm run test:browser`: Web Preview renders a server bound to 127.0.0.1, including an
asset referenced by absolute path; `ricedos notify` and `xdg-open` from bash reach the
desktop (toast, Viewer). `npm run test:guest`: CLI requests and replies, `pbcopy` stdin,
`notify-send` options. Software install of `tree` with live apt output checked by hand in
a real Brave window.

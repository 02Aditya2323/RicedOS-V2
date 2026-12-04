# Implementation Plan: Linux ⇄ Desktop Integration

## Overview

CLI first (it reuses agent events), then previews (they need TCP channels), then the
apps that build on both.

## Tasks

- [x] 1. `ricedos` CLI
  - [x] 1.1 Write `src/guest/ricedos.c` with the six commands and argv[0] aliases
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.7_
  - [x] 1.2 Desktop handler in `App.tsx`; reply with status
    - _Requirements: 1.8_
  - [x] 1.3 Link aliases in the agent; set `$BROWSER` in `profile.sh`
    - _Requirements: 1.9_
  - [x] 1.4 Add CLI checks to `tools/test-guest.mjs` and `tools/test-browser.mjs`

- [x] 2. Web Preview
  - [x] 2.1 Port-change notification with "Open preview"
    - _Requirements: 2.1_
  - [x] 2.2 `/__guest/<port>/` in `public/sw.js` → `guestBridge.ts` → `http.ts` over TCP channel
    - Register the service worker in development too
    - _Requirements: 2.2, 2.3_
  - [x] 2.3 Absolute-path routing by client/referrer; Location rewrite; per-port cookie jar; strip XFO/CSP
    - _Requirements: 2.4, 2.5, 2.6, 2.7_
  - [x] 2.4 `PreviewApp.tsx` window with address bar and reload

- [x] 3. Software
  - [x] 3.1 `workspace/catalog.ts` with categories; `SoftwareApp.tsx` runs apt in a PTY with live output
    - _Requirements: 3.1, 3.2, 3.3_

- [x] 4. SQLite Studio
  - [x] 4.1 Export `sqlEngine()` from `localAccount.ts`; `DatabaseApp.tsx` loads `.db` from the tree, queries, saves back
    - _Requirements: 4.1, 4.2, 4.3_

- [x] 5. Files and Viewer
  - [x] 5.1 Finder-style `FileManager.tsx`: icon/list/column views, thumbnails, preview pane, Get Info, drag/drop
    - _Requirements: 5.1, 5.2_
  - [x] 5.2 `files/QuickLook.tsx` on Space
    - _Requirements: 5.1_
  - [x] 5.3 `ViewerApp.tsx` for image, video, audio, PDF, Markdown (`workspace/markdown.ts`), HTML
    - _Requirements: 5.3_
  - [x] 5.4 Drawn app and file icon sets (`appIcons.ts`, `fileIcons.ts`, `tools/icon-sheet.mjs`)

- [x] 6. Checkpoint
  - `npm run test:browser` and `npm run test:guest` pass

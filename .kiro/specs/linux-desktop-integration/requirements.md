# Requirements Document

## Introduction

This document specifies Linux ⇄ Desktop Integration: the features that only make sense
because a real Linux and the desktop share one machine. Programs in Linux drive the
desktop through the `ricedos` CLI; servers in Linux open in a desktop window; and desktop
apps (Files, Software, SQLite Studio, Viewer) work directly on Linux's files and packages.

## Glossary

- **CLI**: `ricedos` (`src/guest/ricedos.c`) and its aliases `xdg-open`, `sensible-browser`, `www-browser`, `notify-send`, `pbcopy`.
- **Preview_URL**: `/__guest/<port>/<path>`, handled by the service worker (`public/sw.js`).
- **Guest_Bridge**: `src/workspace/guestBridge.ts`, which answers the service worker by opening an agent TCP channel.
- **Software_App**: one-click installer for curated Debian packages (`CATALOG` in `workspace/catalog.ts`).
- **SQLite_Studio**: `DatabaseApp.tsx`, sql.js on `.db` files in Linux.
- **Viewer**: `ViewerApp.tsx` for images, video, audio, PDF, Markdown and HTML.

## Requirements

### Requirement 1: Linux drives the desktop

**User Story:** As a developer, I want commands in Linux to open things on the desktop, so that the terminal and the desktop feel like one computer.

#### Acceptance Criteria

1. WHEN the user runs `ricedos open <path>` or `xdg-open <path>`, THE desktop SHALL open folders in Files, `.db` files in SQLite_Studio and media or documents in the Viewer.
2. WHEN the argument to `open` is a URL, THE desktop SHALL open it in the browser.
3. WHEN the user runs `ricedos preview <port>`, THE desktop SHALL open Web Preview on that port.
4. WHEN the user runs `ricedos notify <text> [ok|warn|error]` or `notify-send`, THE desktop SHALL show a notification.
5. WHEN the user pipes into `ricedos copy` or `pbcopy`, THE desktop SHALL put stdin on the browser clipboard.
6. WHEN the user runs `ricedos theme` with no name, THE CLI SHALL list rice presets; with a name, THE desktop SHALL apply it.
7. WHEN the user runs `ricedos wallpaper <file>`, THE desktop SHALL use that image or video from Linux as wallpaper.
8. THE CLI SHALL print the desktop's reply and exit with its status.
9. THE guest environment SHALL set `$BROWSER` so `python -m webbrowser`, git and npm open links on the desktop.

### Requirement 2: Previews of servers in Linux

**User Story:** As a developer, I want to see my Flask or Node server in a window, so that I can build web apps entirely in the tab.

#### Acceptance Criteria

1. WHEN a new listening port appears in Linux, THE desktop SHALL show a notification offering "Open preview".
2. WHEN the browser requests a Preview_URL, THE service worker SHALL forward it to the Guest_Bridge, which SHALL speak HTTP/1.1 over an agent TCP channel and return the response.
3. THE preview SHALL reach servers bound only to `localhost` inside Linux.
4. WHEN a preview page requests an absolute path such as `/static/app.js`, THE service worker SHALL route it to the same port, by the requesting client or its referrer.
5. THE service worker SHALL rewrite `Location` headers that point at `localhost:<port>`.
6. THE service worker SHALL keep a per-port cookie jar.
7. THE service worker SHALL drop `X-Frame-Options` and CSP from preview responses so the page renders in the Preview window.

### Requirement 3: Software

**User Story:** As a user, I want to install tools with one click, so that I do not need to know apt.

#### Acceptance Criteria

1. THE Software_App SHALL list curated packages by category (Developer, Languages, Utilities, Network, Fun).
2. WHEN the user installs a package, THE Software_App SHALL run apt in a PTY and stream its output live.
3. THE Software_App SHALL also install any package name from the archive.

### Requirement 4: SQLite Studio

**User Story:** As a developer, I want to query a `.db` file that lives in Linux, so that I can inspect app data without a CLI.

#### Acceptance Criteria

1. WHEN the user opens a `.db` file, THE SQLite_Studio SHALL load it from the shared tree into sql.js.
2. THE SQLite_Studio SHALL run queries at native WebAssembly speed and show results as a table.
3. WHEN the user saves, THE SQLite_Studio SHALL write the database back to the same path in Linux.

### Requirement 5: Files and Viewer

**User Story:** As a user, I want a Finder-style file manager and viewer on Linux's files, so that I can work without the terminal.

#### Acceptance Criteria

1. THE Files app SHALL provide icon, list and column views, image thumbnails, Quick Look (Space), a preview pane, Get Info, drag to move and drop to upload.
2. THE Files app SHALL follow Linux changes live from the change feed.
3. THE Viewer SHALL show images with folder navigation, video, audio, PDF, Markdown and HTML from Linux.

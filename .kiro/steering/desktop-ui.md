---
inclusion: fileMatch
fileMatchPattern: ["src/components/**/*.tsx", "src/workspace/**/*.ts", "src/workspace/**/*.tsx", "src/styles/**/*.css", "src/index.css", "src/App.tsx"]
---

# Desktop UI conventions

The shell is Hyprland-style: tiling and floating windows, four workspaces, overview,
launcher, dock, notifications, video wallpapers, rice presets, graphics levels and
keybindings.

## Data rules

- **Apps talk to Linux only through `LinuxRuntime`.** Never import `src/runtime/*`.
- **Subscribe, do not poll.** Files, Code and Git refresh on the runtime's `files` event
  (throttled to ~1 per second). Add polling only for things Linux has no event for, and
  say why in a comment.
- **Never fake guest data.** If the agent is not ready, show a waiting state. If a request
  fails, show the error text from Linux.
- **Editor saves pass the revision.** `writeTextFile` checks the SHA-256 revision and
  refuses to overwrite a file changed elsewhere. Surface that conflict; do not force.

## Styling rules

- Colours come from CSS variables (`--accent-color`, `--accent-glow`, `--glass-blur`,
  `--window-bg` and the preset variables in `usePersonalization`). No hard-coded hex in
  components.
- Rice presets live in `workspace/presets.ts` (`RICE_PRESETS`, accents, wallpapers).
  `ricedos theme <name>` applies them from Linux, so a preset name is a public API:
  keep names stable and lowercase-matchable.
- Respect the graphics level (`workspace/graphics.ts`): blur, shadows and video wallpaper
  must turn off on the low level. Respect `prefers-reduced-motion`.
- Icons: app and file icons come from `appIcons.ts` and `fileIcons.ts` (drawn for RicedOS).
  Use lucide-react only for small UI glyphs. Review the set with
  `node tools/icon-sheet.mjs icons.html`.

## Windows

- One app per `components/<Name>App.tsx` (or the existing component name), registered in
  `workspace/apps.tsx` with its icon and default size.
- Keyboard shortcuts are declared in `workspace/shortcuts.ts`, never ad hoc `keydown`
  listeners on `window`.

## Verify

```sh
npx tsc --noEmit -p .
npm run test:browser     # 13 checks in headless Brave/Chromium
```

Check a visual change by hand in a real browser window too: headless runs do not show
blur, video or GPU issues.

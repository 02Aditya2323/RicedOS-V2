# Design Document: Halloween Theme

## Overview

The theme plugs into the personalization system that already exists. A Rice_Preset sets
accent, glass opacity, blur and terminal colour; `usePersonalization` writes them as CSS
variables; every component already reads those variables. So the Halloween look is mostly
data (a preset, a gradient wallpaper, two colour entries) plus a few scoped CSS rules that
apply only while the Haunted preset is active.

## Architecture

```mermaid
graph TD
    P[presets.ts: RICE_PRESETS + Haunted] --> UP[usePersonalization]
    W[presets.ts: WALLPAPER_PRESETS + Midnight Graveyard] --> UP
    UP --> V["CSS variables on the root: --accent-color, --accent-glow, --window-bg, --glass-blur"]
    UP --> A["App.tsx: data-rice=haunted when the accent is Pumpkin"]
    A --> CSS[styles/haunted.css scoped rules]
    A --> HL[HauntedLayer: bats, fog, embers]
    G[graphics.ts level] --> CSS
    RM[prefers-reduced-motion] --> CSS
    CLI[ricedos theme haunted] --> APP[App.tsx theme case] --> UP
    RF[src/guest/ricefetch] --> T[terminal]
```

### Key Design Decisions

1. **Data first.** Most of the theme is a new entry in `RICE_PRESETS`. The CLI, Settings
   and launcher already list presets, so they pick it up with no new code.
2. **Scoped extras.** Effects beyond the variables (ghost mark, fog on the wallpaper,
   glowing dock indicator) live in `styles/haunted.css` under `[data-rice="haunted"]`, so
   choosing another preset removes them all.
3. **SVG wallpaper.** One ~21 KB vector file: sharp at any size, far cheaper than a video.
4. **Seasonal default only for new profiles.** Existing users keep their saved choice.
5. **Pumpkin logo in `ricefetch`**, a shell script already in `src/guest/`: no rebuild of
   C binaries needed.

## Components and Interfaces

### Palette

| Role | Value |
| --- | --- |
| Accent (Pumpkin) | `#ff7a18` |
| Accent glow | `rgba(255, 122, 24, 0.45)` |
| Glass | `rgba(18, 10, 28, 0.55)`, blur 14 px |
| Terminal (Ghost Green) | `#b8f5a0`, glow `rgba(184, 245, 160, 0.4)` |
| Wallpaper | `public/haunted.svg`: moon, bats, haunted house, graveyard, jack-o-lanterns |

Check: `#b8f5a0` on `#120a1c` and `#ff7a18` on `#120a1c` both exceed 4.5:1.

### Files touched

- `src/workspace/presets.ts`: Haunted Rice_Preset, Midnight Graveyard wallpaper, Pumpkin
  accent, Ghost Green terminal colour.
- `src/workspace/haunted.ts` (new): the preset values, `isHauntedAccent`, `hauntedSaved`.
- `src/workspace/usePersonalization.ts`: Seasonal Default for profiles with no saved
  personalization.
- `src/App.tsx`: `data-rice` on `.desktop-environment` from the accent; `applyRice`
  switches to the Haunted wallpaper; `HauntedLayer` over the wallpaper.
- `src/components/shell/HauntedLayer.tsx` (new): bats, fog, embers; `PumpkinMark`, `BatGlyph`.
- `public/haunted.svg` (new, ~21 KB): the Midnight Graveyard wallpaper.
- `src/styles/haunted.css` (new): ghost mark, fog layer, dock glow; disabled under the low
  Graphics_Level and `prefers-reduced-motion`.
- `src/components/shell/BootScreen.tsx`, `src/components/LocalAuthGate.tsx`: use the
  variables; add the mark.
- `src/guest/ricefetch`: pumpkin ASCII logo.

## Data Models

```ts
{ name: "Haunted", description: "Pumpkin glow in the dark", accent: "#ff7a18",
  opacity: 0.55, blur: 14, terminal: "#b8f5a0" }
```

## Correctness Properties

### Property 1: The preset is reachable everywhere presets are

*For any* surface that lists presets (Settings, launcher, `ricedos theme`), Haunted appears and applies the same values.

**Validates: Requirements 1.4, 1.5, 1.6**

### Property 2: Leaving the theme leaves no trace

*For any* preset other than Haunted, no `[data-rice="haunted"]` rule applies.

**Validates: Requirements 6.2**

### Property 3: Low graphics means no extra cost

*For any* session on the low Graphics_Level or with reduced motion, no theme animation runs.

**Validates: Requirements 5.1, 5.2**

### Property 4: Saved choices win

*For any* profile with saved personalization, the first load after this change shows the saved preset.

**Validates: Requirements 2.2**

## Error Handling

An unknown `ricedos theme` name still returns the existing error and the preset list.

## Testing Strategy

- `npx tsc --noEmit -p .`
- `npm run test:browser`, plus a check that `ricedos theme haunted` replies OK and sets
  the accent variable to `#ff7a18`.
- `npm run bench:boot -- prod 3` before and after; record both in `TEST_RESULTS.md`.
- Manual check in a real browser window at each Graphics_Level and with reduced motion.

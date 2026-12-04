# Implementation Plan: Halloween Theme

## Overview

Data first (presets), then scoped CSS, then boot/login, then the Linux greeting, then
verification. Each task is small enough for one commit.

## Tasks

- [x] 1. Presets
  - [x] 1.1 Add Haunted to `RICE_PRESETS`, Pumpkin to `ACCENT_PRESETS`, Ghost Green to `TERMINAL_COLOR_PRESETS`
    - _Requirements: 1.1, 1.3_
  - [x] 1.2 Add Midnight Graveyard (`public/haunted.svg`, ~21 KB) to `WALLPAPER_PRESETS`
    - _Requirements: 1.2_
  - [x] 1.3 Confirm `ricedos theme`, Settings → Appearance and the launcher list Haunted
    - _Requirements: 1.4, 1.5, 1.6_

- [x] 2. Scoped theme layer
  - [x] 2.1 Set `data-rice` on the desktop root in `App.tsx` (derived from the accent)
    - _Requirements: 6.2_
  - [x] 2.2 Create `src/styles/haunted.css`: bats, fog, embers (`HauntedLayer.tsx`), bar, dock cobweb, window glow, boot and login styles under `[data-rice="haunted"]`
    - _Requirements: 1.1_
  - [x] 2.3 Disable animations, blur and glow on the low Graphics_Level and under `prefers-reduced-motion`
    - _Requirements: 5.1, 5.2_

- [x] 3. Seasonal default
  - [x] 3.1 New profiles start with Haunted + Midnight Graveyard; saved choices win
    - _Requirements: 2.1, 2.2_

- [x] 4. Boot and login
  - [x] 4.1 Boot screen uses theme variables and shows the mark beside progress text
    - _Requirements: 3.1, 3.3_
  - [x] 4.2 Login screen uses theme variables
    - _Requirements: 3.2_

- [ ] 5. Linux greeting
  - [x] 5.1 Pumpkin ASCII logo in `src/guest/ricefetch`
    - _Requirements: 4.1_
  - [ ] 5.2 Prompt colours follow the terminal colour of the preset
    - _Requirements: 4.2_

- [ ] 6. Verify
  - [x] 6.1 `npx tsc --noEmit -p .` and `npm run test:browser`
    - _Requirements: 6.1_
  - [ ]* 6.2 Browser check: `ricedos theme haunted` replies OK and sets `--accent-color` to `#ff7a18`
    - _Requirements: 1.4_
  - [ ] 6.3 `npm run bench:boot -- prod 3` before and after; record in `TEST_RESULTS.md`
    - _Requirements: 5.3, 5.4_
  - [ ] 6.4 Manual check at each Graphics_Level and with reduced motion
    - _Requirements: 5.1, 5.2_

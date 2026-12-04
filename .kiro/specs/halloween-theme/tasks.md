# Implementation Plan: Halloween Theme

## Overview

Data first (presets), then scoped CSS, then boot/login, then the Linux greeting, then
verification. Each task is small enough for one commit.

## Tasks

- [ ] 1. Presets
  - [ ] 1.1 Add Haunted to `RICE_PRESETS`, Pumpkin to `ACCENT_PRESETS`, Ghost Green to `TERMINAL_COLOR_PRESETS`
    - _Requirements: 1.1, 1.3_
  - [ ] 1.2 Add Midnight Graveyard gradient to `WALLPAPER_PRESETS`
    - _Requirements: 1.2_
  - [ ] 1.3 Confirm `ricedos theme`, Settings → Appearance and the launcher list Haunted
    - _Requirements: 1.4, 1.5, 1.6_

- [ ] 2. Scoped theme layer
  - [ ] 2.1 Set `data-rice` on the desktop root from `usePersonalization`
    - _Requirements: 6.2_
  - [ ] 2.2 Create `src/styles/haunted.css`: ghost mark, fog layer, dock glow under `[data-rice="haunted"]`
    - _Requirements: 1.1_
  - [ ] 2.3 Disable animations, blur and glow on the low Graphics_Level and under `prefers-reduced-motion`
    - _Requirements: 5.1, 5.2_

- [ ] 3. Seasonal default
  - [ ] 3.1 New profiles start with Haunted + Midnight Graveyard; saved choices win
    - _Requirements: 2.1, 2.2_

- [ ] 4. Boot and login
  - [ ] 4.1 Boot screen uses theme variables and shows the mark beside progress text
    - _Requirements: 3.1, 3.3_
  - [ ] 4.2 Login screen uses theme variables
    - _Requirements: 3.2_

- [ ] 5. Linux greeting
  - [ ] 5.1 Pumpkin ASCII logo in `src/guest/ricefetch`
    - _Requirements: 4.1_
  - [ ] 5.2 Prompt colours follow the terminal colour of the preset
    - _Requirements: 4.2_

- [ ] 6. Verify
  - [ ] 6.1 `npx tsc --noEmit -p .` and `npm run test:browser`
    - _Requirements: 6.1_
  - [ ]* 6.2 Browser check: `ricedos theme haunted` replies OK and sets `--accent-color` to `#ff7a18`
    - _Requirements: 1.4_
  - [ ] 6.3 `npm run bench:boot -- prod 3` before and after; record in `TEST_RESULTS.md`
    - _Requirements: 5.3, 5.4_
  - [ ] 6.4 Manual check at each Graphics_Level and with reduced motion
    - _Requirements: 5.1, 5.2_

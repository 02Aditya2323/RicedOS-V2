# Requirements Document

## Introduction

This document specifies the Halloween theme for RicedOS v2, made for the Kiroween 2026
demo. It adds a dark, spooky rice to the existing personalization system (rice presets,
wallpapers, accents, terminal colours) and touches the boot, login and Linux-side
greeting. It is a theme, not a redesign: layout, apps and behaviour stay the same, and
every existing preset keeps working.

## Glossary

- **Rice_Preset**: an entry in `RICE_PRESETS` (`src/workspace/presets.ts`): name, description, accent, opacity, blur, terminal colour.
- **Wallpaper_Preset**: an entry in `WALLPAPER_PRESETS` (image, video or CSS gradient).
- **Haunted_Preset**: the new Rice_Preset named "Haunted".
- **Graphics_Level**: the user's effects setting in `workspace/graphics.ts`.
- **Seasonal_Default**: the preset a brand-new profile starts with.

## Requirements

### Requirement 1: Haunted rice preset

**User Story:** As a user, I want a Halloween rice in one click, so that the desktop matches the season.

#### Acceptance Criteria

1. THE presets module SHALL add a Rice_Preset named "Haunted" with a pumpkin-orange accent, a deep purple-black glass and a matching terminal colour.
2. THE presets module SHALL add a Wallpaper_Preset "Midnight Graveyard" drawn as one small SVG file (under 50 KB), so it costs almost no download.
3. THE presets module SHALL add a "Pumpkin" accent and a "Ghost Green" terminal colour.
4. WHEN the user runs `ricedos theme haunted` in Linux, THE desktop SHALL apply the Haunted_Preset.
5. WHEN the user runs `ricedos theme`, THE CLI output SHALL list Haunted with the other presets.
6. THE Haunted_Preset SHALL appear in Settings → Appearance and in the launcher's preset actions.

### Requirement 2: Seasonal default

**User Story:** As a judge opening the demo for the first time, I want to see the Halloween look at once, so that the theme is obvious without setup.

#### Acceptance Criteria

1. WHEN a new local profile is created, THE desktop SHALL start with the Haunted_Preset and the Midnight Graveyard wallpaper.
2. WHEN a profile already has saved personalization, THE desktop SHALL keep the user's choice.

### Requirement 3: Boot and login screens

**User Story:** As a user, I want the boot and sign-in screens to match, so that the theme starts before the desktop.

#### Acceptance Criteria

1. WHILE Linux boots, THE boot screen SHALL use the Haunted colours and show a small animated ghost or pumpkin mark beside the progress text.
2. THE login screen SHALL use the Haunted colours when it is the Seasonal_Default.
3. THE boot log text and progress SHALL stay readable (contrast ratio at least 4.5:1).

### Requirement 4: Linux-side greeting

**User Story:** As a user, I want Linux itself to join in, so that the terminal feels themed too.

#### Acceptance Criteria

1. WHEN the user runs `ricefetch`, THE output SHALL show a pumpkin ASCII logo beside the system info.
2. THE login shell prompt colours SHALL follow the terminal colour of the active preset (no change to prompt text).

### Requirement 5: Performance and accessibility

**User Story:** As a user on a slow laptop, I want the theme to cost nothing extra, so that Linux stays fast.

#### Acceptance Criteria

1. WHERE the Graphics_Level is low, THE theme SHALL turn off its animations, blur and glow.
2. WHERE the user prefers reduced motion, THE theme SHALL show still marks instead of animations.
3. THE theme SHALL add no network download larger than 50 KB.
4. THE theme SHALL NOT change boot time measured by `npm run bench:boot`.

### Requirement 6: Nothing else changes

**User Story:** As an existing user, I want my current rice to keep working, so that the theme is opt-out.

#### Acceptance Criteria

1. THE existing presets Glacier, Nocturne, Ember and Minimal SHALL keep their names and values.
2. WHEN the user picks another preset, THE desktop SHALL remove every Haunted-only effect.

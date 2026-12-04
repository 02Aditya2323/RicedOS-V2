// The RicedOS app icon set: soft pastel tiles with bespoke two-tone glyphs, drawn on a
// 64×64 grid. Markup only (no imports), so the same source renders in React and in the
// Node-generated preview sheet (tools/icon-sheet.mjs).

export type IconName =
  | "terminal" | "files" | "code" | "notes" | "monitor" | "preview" | "viewer" | "software"
  | "database" | "settings" | "wallpaper" | "apps";

interface Spec { top: string; bottom: string; glyph: (id: (name: string) => string) => string }

/** Gear outline with rounded teeth, centred on (32, 32). */
function gear(teeth: number, outer: number, inner: number) {
  const points: string[] = [];
  for (let i = 0; i < teeth * 4; i++) {
    const angle = (i / (teeth * 4)) * Math.PI * 2 - Math.PI / 2;
    const radius = i % 4 === 0 || i % 4 === 1 ? outer : inner;
    points.push(`${(32 + Math.cos(angle) * radius).toFixed(2)},${(32 + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return points.join(" ");
}

const SPECS: Record<IconName, Spec> = {
  terminal: {
    top: "#3a4060", bottom: "#161a29",
    glyph: () => `
      <circle cx="15.5" cy="14.5" r="2.1" fill="#f38ba8"/><circle cx="22" cy="14.5" r="2.1" fill="#f9e2af"/><circle cx="28.5" cy="14.5" r="2.1" fill="#a6e3a1"/>
      <path d="M17 26.5 26.5 33 17 39.5" fill="none" stroke="#a6e3a1" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="31" y="37" width="15" height="4.4" rx="2.2" fill="#e8ecff"/>`,
  },
  files: {
    top: "#92b6ff", bottom: "#4f70e6",
    glyph: (id) => `
      <defs><linearGradient id="${id("flap")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e4ebff"/></linearGradient></defs>
      <path d="M13 21a4.5 4.5 0 0 1 4.5-4.5h9.2a3 3 0 0 1 2.1.9l3.4 3.4h14.3A4.5 4.5 0 0 1 51 25.3V42H13Z" fill="#c9d8ff"/>
      <path d="M11 29.5A4.5 4.5 0 0 1 15.5 25h33a4.5 4.5 0 0 1 4.5 4.5V43a5.5 5.5 0 0 1-5.5 5.5h-32A5.5 5.5 0 0 1 10 43Z" fill="url(#${id("flap")})"/>
      <rect x="17" y="40" width="11" height="3.2" rx="1.6" fill="#92b6ff"/>`,
  },
  code: {
    top: "#ab9cff", bottom: "#6553e0",
    glyph: () => `
      <rect x="11" y="14" width="42" height="36" rx="7" fill="#1d1a3d" fill-opacity=".72"/>
      <rect x="16" y="21" width="9" height="3.4" rx="1.7" fill="#f5c2e7"/><rect x="27.5" y="21" width="14" height="3.4" rx="1.7" fill="#89dceb"/>
      <rect x="21" y="28" width="17" height="3.4" rx="1.7" fill="#a6e3a1"/>
      <rect x="21" y="35" width="7" height="3.4" rx="1.7" fill="#f9e2af"/><rect x="30.5" y="35" width="11" height="3.4" rx="1.7" fill="#cba6f7"/>
      <rect x="16" y="42" width="6" height="3.4" rx="1.7" fill="#f5c2e7"/><rect x="24.5" y="41.2" width="2.4" height="5" rx="1.2" fill="#e8ecff"/>`,
  },
  notes: {
    top: "#ffe3a1", bottom: "#efb64f",
    glyph: () => `
      <rect x="15" y="13" width="34" height="39" rx="5.5" fill="#fffdf6"/>
      <path d="M15 18.5A5.5 5.5 0 0 1 20.5 13h23a5.5 5.5 0 0 1 5.5 5.5V21H15Z" fill="#f29d58"/>
      <circle cx="22" cy="17" r="1.5" fill="#fff1df"/><circle cx="32" cy="17" r="1.5" fill="#fff1df"/><circle cx="42" cy="17" r="1.5" fill="#fff1df"/>
      <path d="M21 28.5h22M21 34.5h22M21 40.5h14" stroke="#efc778" stroke-width="2.6" stroke-linecap="round"/>`,
  },
  monitor: {
    top: "#ffab95", bottom: "#e9665b",
    glyph: () => `
      <rect x="11" y="14" width="42" height="31" rx="6.5" fill="#fff8f6"/>
      <path d="M16.5 33h7l3.5-9 5.5 15 4-10h11" fill="none" stroke="#e9665b" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="25" y="47.5" width="14" height="3.6" rx="1.8" fill="#fff8f6" fill-opacity=".85"/>`,
  },
  preview: {
    top: "#83e8d9", bottom: "#27a89b",
    glyph: () => `
      <rect x="10" y="13" width="44" height="38" rx="7" fill="#ffffff"/>
      <path d="M10 20a7 7 0 0 1 7-7h30a7 7 0 0 1 7 7v2H10Z" fill="#d5f6f0"/>
      <circle cx="16" cy="17.6" r="1.6" fill="#27a89b"/><circle cx="21" cy="17.6" r="1.6" fill="#27a89b" fill-opacity=".6"/><circle cx="26" cy="17.6" r="1.6" fill="#27a89b" fill-opacity=".35"/>
      <g fill="none" stroke="#27a89b" stroke-width="2.4"><circle cx="32" cy="36.5" r="9.5"/><ellipse cx="32" cy="36.5" rx="4.2" ry="9.5"/><path d="M22.5 36.5h19"/></g>`,
  },
  viewer: {
    top: "#ffb3d2", bottom: "#dc6797",
    glyph: (id) => `
      <defs><clipPath id="${id("pic")}"><rect x="15.5" y="18.5" width="33" height="24" rx="3.5"/></clipPath></defs>
      <rect x="11" y="14" width="42" height="36" rx="7" fill="#ffffff"/>
      <g clip-path="url(#${id("pic")})"><rect x="15.5" y="18.5" width="33" height="24" fill="#ffe1ec"/>
        <path d="M14 43l10.5-11.5 7 7 4.5-4.5L50 43Z" fill="#dc6797"/><circle cx="40.5" cy="25.5" r="3.4" fill="#ffb86b"/></g>
      <rect x="15.5" y="45" width="10" height="2.4" rx="1.2" fill="#f4b6cf"/>`,
  },
  software: {
    top: "#ffc684", bottom: "#ee8434",
    glyph: () => `
      <path d="M24.5 24v-3.2a7.5 7.5 0 0 1 15 0V24" fill="none" stroke="#fff6ec" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M15.5 23h33l-2.6 24.2a4.5 4.5 0 0 1-4.5 4H22.6a4.5 4.5 0 0 1-4.5-4Z" fill="#ffffff"/>
      <path d="M32 30v12.5M27 37.6l5 5 5-5" fill="none" stroke="#ee8434" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  database: {
    top: "#a9e6a4", bottom: "#4fa75d",
    glyph: () => `
      <path d="M17 19v26c0 2.9 6.7 5.5 15 5.5s15-2.6 15-5.5V19" fill="#eafbe8"/>
      <g fill="none" stroke="#4fa75d" stroke-width="2.2"><path d="M17 28c0 2.9 6.7 5.5 15 5.5s15-2.6 15-5.5"/><path d="M17 37c0 2.9 6.7 5.5 15 5.5s15-2.6 15-5.5"/></g>
      <ellipse cx="32" cy="19" rx="15" ry="5.5" fill="#ffffff"/>
      <circle cx="41" cy="30.5" r="1.6" fill="#4fa75d"/><circle cx="41" cy="39.5" r="1.6" fill="#4fa75d"/>`,
  },
  settings: {
    top: "#c6cddb", bottom: "#78819a",
    glyph: () => `
      <polygon points="${gear(8, 20, 15.2)}" fill="#ffffff" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="32" cy="32" r="9.5" fill="#e6e9f1"/><circle cx="32" cy="32" r="5" fill="#78819a"/>`,
  },
  wallpaper: {
    top: "#cbb8ff", bottom: "#ff92c2",
    glyph: (id) => `
      <defs><clipPath id="${id("tile")}"><rect x="4" y="4" width="56" height="56" rx="16"/></clipPath></defs>
      <g clip-path="url(#${id("tile")})">
        <circle cx="41" cy="22" r="7" fill="#fff7e8"/><circle cx="44" cy="19.5" r="6" fill="#d6b5f0"/>
        <path d="M4 44c7-9 15-10 22-4 6-8 16-9 26-1 3 2.4 5 5 8 8V60H4Z" fill="#ffffff" fill-opacity=".55"/>
        <path d="M4 50c9-7 18-7 27-1 8-5 18-5 29 3V60H4Z" fill="#ffffff"/></g>
      <circle cx="18" cy="17" r="1.2" fill="#ffffff"/><circle cx="26" cy="13" r="0.9" fill="#ffffff"/><circle cx="14" cy="26" r="0.9" fill="#ffffff"/>`,
  },
  apps: {
    top: "#454c70", bottom: "#23273b",
    glyph: () => `
      <rect x="16" y="16" width="14" height="14" rx="4.5" fill="#e8ecff"/><rect x="34" y="16" width="14" height="14" rx="4.5" fill="#92b6ff"/>
      <rect x="16" y="34" width="14" height="14" rx="4.5" fill="#e8ecff" fill-opacity=".8"/><rect x="34" y="34" width="14" height="14" rx="4.5" fill="#e8ecff" fill-opacity=".6"/>`,
  },
};

export const ICON_NAMES = Object.keys(SPECS) as IconName[];

/** Inner markup for a 64×64 viewBox. `uid` keeps gradient ids unique per instance. */
export function appIconMarkup(name: IconName, uid: string): string {
  const spec = SPECS[name];
  const id = (part: string) => `${uid}-${part}`;
  return `
    <defs>
      <linearGradient id="${id("bg")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${spec.top}"/><stop offset="1" stop-color="${spec.bottom}"/></linearGradient>
      <radialGradient id="${id("shine")}" cx=".3" cy="0" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id("edge")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".35" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient>
      <filter id="${id("lift")}" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.4" stdDeviation="1.3" flood-color="#0b0e1a" flood-opacity=".28"/></filter>
    </defs>
    <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#${id("bg")})"/>
    <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#${id("shine")})"/>
    <g filter="url(#${id("lift")})">${spec.glyph(id)}</g>
    <rect x="4.5" y="4.5" width="55" height="55" rx="15.5" fill="none" stroke="url(#${id("edge")})"/>`;
}

/** The RicedOS mark: a bowl of rice with chopsticks, on a 32×32 grid. Uses currentColor. */
export const LOGO_MARKUP = `
  <path d="M20.5 3.2 27 10.8M24.2 2.2l4.6 9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity=".75"/>
  <path d="M7 15.2a9 7 0 0 1 18 0Z" fill="currentColor" fill-opacity=".45"/>
  <ellipse cx="12.4" cy="11.6" rx="1.2" ry="2" transform="rotate(-35 12.4 11.6)" fill="currentColor" fill-opacity=".9"/>
  <ellipse cx="17.6" cy="10.4" rx="1.2" ry="2" transform="rotate(20 17.6 10.4)" fill="currentColor" fill-opacity=".9"/>
  <path d="M4 15.6h24a12 12 0 0 1-24 0Z" fill="currentColor"/>
  <path d="M10 29h12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`;

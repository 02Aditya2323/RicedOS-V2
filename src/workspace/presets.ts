import { HAUNTED, HAUNTED_WALLPAPER } from "./haunted";

/**
 * Media Type Detection Heuristic
 *
 * Determines whether a given wallpaper source string or Blob URL represents a video format.
 * Checks explicit wallpaperType overrides, MIME types (data:video/), and known video extensions.
 *
 * @param {string} src - The URL, Blob URL, or data URI of the media asset.
 * @param {string} [type] - Optional explicit type override ("video" | "image" | "gradient").
 * @returns {boolean} True if the media should be rendered via HTML5 <video>.
 */
export const isVideoMedia = (src: string, type?: string): boolean => {
  if (type === "video") return true;
  if (!src) return false;
  if (src.startsWith("data:video/")) return true;
  const lower = src.toLowerCase();
  return (
    lower.endsWith(".mp4") ||
    lower.endsWith(".webm") ||
    lower.endsWith(".mov") ||
    lower.endsWith(".m4v") ||
    lower.endsWith(".mkv") ||
    lower.includes(".mp4?") ||
    lower.includes(".webm?")
  );
};

// Preset Wallpapers
export const WALLPAPER_PRESETS = [
  {
    id: "midnight-graveyard",
    name: "Midnight Graveyard",
    value: HAUNTED_WALLPAPER,
    thumb: HAUNTED_WALLPAPER,
    type: "image",
  },
  {
    id: "p3-live-video",
    name: "Persona 3 (Live Video)",
    value: "/wallpaper.mp4",
    thumb: "/wallpaper.jpeg",
    type: "video",
  },
  {
    id: "p3-day",
    name: "Persona 3 (Train)",
    value: "/wallpaper.jpeg",
    thumb: "/wallpaper.jpeg",
    type: "image",
  },
  {
    id: "p3-night",
    name: "Persona 3 (Midnight)",
    value: "/wallpaper2.jpg",
    thumb: "/wallpaper2.jpg",
    type: "image",
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night Cyber",
    value: "linear-gradient(135deg, #16161e 0%, #1a1b26 50%, #24283b 100%)",
    thumb: "linear-gradient(135deg, #16161e 0%, #1a1b26 50%, #24283b 100%)",
    type: "gradient",
  },
  {
    id: "catppuccin",
    name: "Catppuccin Macchiato",
    value: "linear-gradient(135deg, #181926 0%, #24273a 50%, #363a4f 100%)",
    thumb: "linear-gradient(135deg, #181926 0%, #24273a 50%, #363a4f 100%)",
    type: "gradient",
  },
  {
    id: "nord-deep",
    name: "Nord Deep Aurora",
    value: "linear-gradient(135deg, #242933 0%, #2e3440 50%, #3b4252 100%)",
    thumb: "linear-gradient(135deg, #242933 0%, #2e3440 50%, #3b4252 100%)",
    type: "gradient",
  },
  {
    id: "synthwave",
    name: "Synthwave Sunset",
    value:
      "linear-gradient(135deg, #2b1055 0%, #58287f 40%, #a43878 75%, #e96379 100%)",
    thumb:
      "linear-gradient(135deg, #2b1055 0%, #58287f 40%, #a43878 75%, #e96379 100%)",
    type: "gradient",
  },
];

// Accent Color Presets
export const ACCENT_PRESETS = [
  { name: "Tokyo Blue", value: "#7aa2f7" },
  { name: "Sakura Violet", value: "#bb9af7" },
  { name: "Emerald Lime", value: "#9ece6a" },
  { name: "Solar Amber", value: "#e0af68" },
  { name: "Cyber Cyan", value: "#7dcfff" },
  { name: "Crimson Coral", value: "#f7768e" },
  { name: "Pumpkin", value: HAUNTED.accent },
];

export const RICE_PRESETS = [
  {
    name: "Glacier",
    description: "Clear blue glass",
    accent: "#7dcfff",
    opacity: 0.2,
    blur: 16,
    terminal: "#c0caf5",
  },
  {
    name: "Nocturne",
    description: "Deep violet contrast",
    accent: "#bb9af7",
    opacity: 0.52,
    blur: 12,
    terminal: "#e0d8ff",
  },
  {
    name: "Ember",
    description: "Warm amber glow",
    accent: "#e0af68",
    opacity: 0.34,
    blur: 18,
    terminal: "#f6c177",
  },
  {
    name: "Minimal",
    description: "Sharper, lighter on GPU",
    accent: "#a9c8e8",
    opacity: 0.85,
    blur: 0,
    terminal: "#f8fafc",
  },
  HAUNTED,
] as const;

// Terminal Text / Command Color Presets
export const TERMINAL_COLOR_PRESETS = [
  {
    name: "Tokyo Ice (Default)",
    value: "#c0caf5",
    glow: "rgba(192, 202, 245, 0.45)",
  },
  { name: "Cyber Cyan", value: "#7dcfff", glow: "rgba(125, 207, 255, 0.45)" },
  { name: "Matrix Green", value: "#4ade80", glow: "rgba(74, 222, 128, 0.45)" },
  { name: "Retro Amber", value: "#f6c177", glow: "rgba(246, 193, 119, 0.45)" },
  { name: "Neon Pink", value: "#f7768e", glow: "rgba(247, 118, 142, 0.45)" },
  {
    name: "Sakura Purple",
    value: "#bb9af7",
    glow: "rgba(187, 154, 247, 0.45)",
  },
  { name: "Crisp White", value: "#f8fafc", glow: "rgba(248, 250, 252, 0.45)" },
  { name: "Hacker Emerald", value: "#00ff9f", glow: "rgba(0, 255, 159, 0.45)" },
  { name: "Ghost Green", value: HAUNTED.terminal, glow: "rgba(184, 245, 160, 0.4)" },
];

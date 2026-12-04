import { safeLocalStorageGet } from "../idbMedia";

/**
 * The Haunted rice (Kiroween 2026). It is an ordinary rice preset plus a wallpaper; the
 * extra effects in styles/haunted.css apply while the accent is the Haunted pumpkin, so
 * picking any other preset or accent removes them all.
 */
export const HAUNTED = {
  name: "Haunted",
  description: "Pumpkin glow in the dark",
  accent: "#ff7a18",
  opacity: 0.55,
  blur: 14,
  terminal: "#b8f5a0",
} as const;

export const HAUNTED_WALLPAPER = "/haunted.svg";

export const isHauntedAccent = (accent: string | null | undefined) =>
  (accent ?? "").toLowerCase() === HAUNTED.accent;

/** True when the saved accent is Haunted, or nothing is saved yet (the seasonal default). */
export const hauntedSaved = () => {
  const saved = safeLocalStorageGet("weblinux_accent");
  return saved === null || isHauntedAccent(saved);
};

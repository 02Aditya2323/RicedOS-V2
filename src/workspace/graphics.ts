import { useSyncExternalStore } from "react";
import { safeLocalStorageGet } from "../idbMedia";

/**
 * Compositor quality. Backdrop blur is the most expensive effect in the desktop:
 * every blurred layer is recomputed whenever anything behind it changes (a video
 * wallpaper changes every frame), so levels mainly decide where blur is allowed.
 *  - quality:     blur on every window and panel, live video wallpaper
 *  - balanced:    blur only on the focused window; panels are tinted, not blurred
 *  - performance: no blur, poster image instead of video (window motion is kept)
 */
export type GraphicsLevel = "quality" | "balanced" | "performance";
export type GraphicsPreference = "auto" | GraphicsLevel;
const KEY = "ricedos_graphics";

function softwareRenderer() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return true;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(name);
  } catch {
    return false;
  }
}

let detected: GraphicsLevel | undefined;
export function detectGraphics(): GraphicsLevel {
  if (detected) return detected;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const reduced = matchMedia("(prefers-reduced-transparency: reduce)").matches;
  // Brave and other privacy modes report randomised, often low, core counts and
  // memory, so only very low values or a software GPU count as a weak machine.
  detected = reduced || softwareRenderer() || cores <= 2 || memory <= 2 ? "performance" : "balanced";
  return detected;
}

const read = (): GraphicsPreference => {
  const saved = safeLocalStorageGet(KEY);
  return saved === "quality" || saved === "balanced" || saved === "performance" ? saved : "auto";
};
let preference = read();
const listeners = new Set<() => void>();

export function setGraphicsPreference(next: GraphicsPreference) {
  preference = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Storage may be unavailable; the choice still applies for this page.
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useGraphics() {
  const pref = useSyncExternalStore(subscribe, () => preference);
  const level = pref === "auto" ? detectGraphics() : pref;
  return { preference: pref, level, setPreference: setGraphicsPreference };
}

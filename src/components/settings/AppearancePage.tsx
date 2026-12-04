import { Check } from "lucide-react";
import type { usePersonalization } from "../../workspace/usePersonalization";
import { ACCENT_PRESETS, RICE_PRESETS } from "../../workspace/presets";
import { HAUNTED_WALLPAPER, isHauntedAccent } from "../../workspace/haunted";
import { detectGraphics, useGraphics, type GraphicsPreference } from "../../workspace/graphics";
import { Group, Page, Row, Segmented, Slider } from "./ui";

const GRAPHICS_NOTES: Record<GraphicsPreference, string> = {
  auto: "Chosen from this device's hardware.",
  quality: "Blur on every window and panel, live video wallpaper.",
  balanced: "Blur only on the focused window; panels are tinted.",
  performance: "No blur and a still wallpaper: smoothest on any machine.",
};

export function AppearancePage({ model }: { model: ReturnType<typeof usePersonalization> }) {
  const { accentColor, setAccentColor, glassOpacity, setGlassOpacity, glassBlur, setGlassBlur, setTermTextColor } = model;
  const graphics = useGraphics();
  const active = RICE_PRESETS.find((p) => p.accent === accentColor && Math.abs(p.opacity - glassOpacity) < 0.01 && p.blur === glassBlur);
  return (
    <Page title="Appearance" subtitle="Rice the desktop: theme presets, accent colour and how much glass the windows have.">
      <Group title="Rice">
        <div className="st-rices">
          {RICE_PRESETS.map((preset) => (
            <button key={preset.name} className={`st-rice ${active === preset ? "on" : ""}`} onClick={() => {
              setAccentColor(preset.accent);
              setGlassOpacity(preset.opacity);
              setGlassBlur(preset.blur);
              setTermTextColor(preset.terminal);
              if (isHauntedAccent(preset.accent)) {
                model.setWallpaper(HAUNTED_WALLPAPER);
                model.setWallpaperType("image");
              }
            }}>
              <span className="st-rice-preview" style={{ ["--a" as string]: preset.accent, ["--o" as string]: String(0.35 + preset.opacity * 0.6) }}>
                <i className="bar" /><i className="win" /><i className="win two" /><i className="dock" />
              </span>
              <strong>{preset.name}</strong>
              <small>{preset.description}</small>
            </button>
          ))}
        </div>
      </Group>

      <Group title="Colour">
        <Row label="Accent colour" detail="Highlights, focus rings, the current workspace and selections.">
          <div className="st-swatches">
            {ACCENT_PRESETS.map((accent) => (
              <button key={accent.value} className={`st-swatch ${accentColor === accent.value ? "on" : ""}`} style={{ background: accent.value }}
                onClick={() => setAccentColor(accent.value)} title={accent.name} aria-label={accent.name}>
                {accentColor === accent.value && <Check size={12} strokeWidth={3} />}
              </button>
            ))}
            <label className="st-swatch custom" title="Custom colour" style={{ background: ACCENT_PRESETS.some((a) => a.value === accentColor) ? undefined : accentColor }}>
              <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} aria-label="Custom accent colour" />
            </label>
          </div>
        </Row>
      </Group>

      <Group title="Glass" footer="Blur costs GPU time on every frame the wallpaper or a window changes. Lower it if windows feel heavy.">
        <Row label="Blur">
          <Slider label="Blur" value={glassBlur} min={0} max={24} step={2} onChange={setGlassBlur} format={(v) => `${v}px`} />
        </Row>
        <Row label="Window tint">
          <Slider label="Window tint" value={glassOpacity} min={0.05} max={0.95} step={0.05} onChange={setGlassOpacity} format={(v) => `${Math.round(v * 100)}%`} />
        </Row>
      </Group>

      <Group title="Graphics" footer={`${GRAPHICS_NOTES[graphics.preference]}${graphics.preference === "auto" ? ` This device uses ${detectGraphics()}.` : ""}`}>
        <Row label="Quality" detail={`Running at ${graphics.level}`}>
          <Segmented label="Graphics quality" value={graphics.preference} onChange={graphics.setPreference}
            options={(["auto", "quality", "balanced", "performance"] as const).map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} />
        </Row>
      </Group>
    </Page>
  );
}

import {
  IconTerminal,
  IconFolder,
  IconWallpaper,
  IconSettings,
  IconCpu,
  IconWifi,
  IconVolume,
  IconBattery,
  IconPlus,
  IconSliders,
  IconPalette,
  IconRefresh,
  IconX,
  IconCheck,
  IconTux,
  IconInfo,
  IconVolumeX,
  IconMusic,
  IconPlay,
  IconPause,
} from "../icons";
import type { WindowItem } from "../workspace/useDesktop";
import { usePersonalization } from "../workspace/usePersonalization";
import {
  WALLPAPER_PRESETS,
  ACCENT_PRESETS,
  TERMINAL_COLOR_PRESETS,
  isVideoMedia,
} from "../workspace/presets";
import { safeLocalStorageSet, deleteMediaBlob } from "../idbMedia";
import { StoragePanel } from "./StoragePanel";
import { NetworkPanel } from "./NetworkPanel";
import { MachinePanel } from "./MachinePanel";
import { Keyboard } from "lucide-react";
import { KeyboardSettings } from "./KeyboardSettings";
import { useGraphics, detectGraphics, type GraphicsPreference } from "../workspace/graphics";
import { AccountSettings } from "./AccountSettings";
import { useShortcuts } from "../workspace/shortcuts";
import { RICE_PRESETS } from "../workspace/presets";
export function Settings({
  model,
  windows,
  shortcuts,
  username,
  onLock,
}: {
  model: ReturnType<typeof usePersonalization>;
  windows: WindowItem[];
  shortcuts: ReturnType<typeof useShortcuts>;
  username: string;
  onLock: () => void;
}) {
  const {
    showSettings,
    setShowSettings,
    settingsTab,
    setSettingsTab,
    wallpaper,
    setWallpaper,
    wallpaperType,
    setWallpaperType,
    bgmAudio,
    setBgmAudio,
    bgmName,
    setBgmName,
    isMuted,
    setIsMuted,
    wallpaperVolume,
    setWallpaperVolume,
    accentColor,
    setAccentColor,
    glassOpacity,
    setGlassOpacity,
    glassBlur,
    setGlassBlur,
    fontSize,
    setFontSize,
    termTextColor,
    setTermTextColor,
    mediaError,
    setMediaError,
    customWallpaperUrl,
    setCustomWallpaperUrl,
    fileInputRef,
    bgmFileInputRef,
    videoRef,
    audioRef,
    handleFileUpload,
    handleBgmUpload,
  } = model;
  if (!showSettings) return null;
  return (
    <div
      className="settings-modal-backdrop"
      onClick={() => setShowSettings(false)}
    >
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div className="settings-header-title">
            <IconSliders size={18} className="settings-title-icon" />
            <span>Desktop Settings & Configuration</span>
          </div>
          <button
            className="settings-close-btn"
            onClick={() => setShowSettings(false)}
            title="Close Settings"
          >
            <IconX size={16} />
          </button>
        </div>

        <div className="settings-body">
          {/* Navigation Sidebar */}
          <div className="settings-sidebar">
            <button
              className={`settings-nav-item ${settingsTab === "wallpaper" ? "active" : ""}`}
              onClick={() => setSettingsTab("wallpaper")}
            >
              <IconWallpaper size={16} />
              <span>Wallpaper</span>
            </button>

            <button
              className={`settings-nav-item ${settingsTab === "appearance" ? "active" : ""}`}
              onClick={() => setSettingsTab("appearance")}
            >
              <IconPalette size={16} />
              <span>Appearance & Rice</span>
            </button>

            <button
              className={`settings-nav-item ${settingsTab === "terminal" ? "active" : ""}`}
              onClick={() => setSettingsTab("terminal")}
            >
              <IconTerminal size={16} />
              <span>Terminal Config</span>
            </button>

            <button
              className={`settings-nav-item ${settingsTab === "keyboard" ? "active" : ""}`}
              onClick={() => setSettingsTab("keyboard")}
            >
              <Keyboard size={16} />
              <span>Keyboard</span>
            </button>

            <button
              className={`settings-nav-item ${settingsTab === "system" ? "active" : ""}`}
              onClick={() => setSettingsTab("system")}
            >
              <IconInfo size={16} />
              <span>System & Storage</span>
            </button>
          </div>

          {/* Tab Contents */}
          <div className="settings-content">
            {mediaError && (
              <p className="app-error" role="alert">
                {mediaError}
              </p>
            )}
            {/* WALLPAPER TAB */}
            {settingsTab === "wallpaper" && (
              <div className="settings-section">
                <div className="section-title-wrap">
                  <h3>Wallpaper & Themes</h3>
                  <p>
                    Pick a preset aesthetic, upload your own, or paste an image
                    URL.
                  </p>
                </div>

                <div className="wallpaper-presets-grid">
                  {WALLPAPER_PRESETS.map((preset) => {
                    const isSelected = wallpaper === preset.value;
                    return (
                      <div
                        key={preset.id}
                        className={`wallpaper-card ${isSelected ? "selected" : ""}`}
                        onClick={() => {
                          setWallpaper(preset.value);
                          const newType = preset.type as
                            "video" | "image" | "gradient";
                          setWallpaperType(newType);
                          safeLocalStorageSet(
                            "weblinux_wallpaper_type",
                            newType,
                          );
                        }}
                      >
                        <div className="wallpaper-preview">
                          {preset.type === "video" ? (
                            <video
                              src={preset.value}
                              className="wallpaper-preview-media"
                              muted
                              loop
                              autoPlay
                              playsInline
                              controls={false}
                              disablePictureInPicture
                              disableRemotePlayback
                            />
                          ) : (
                            <div
                              className="wallpaper-preview-bg"
                              style={{
                                backgroundImage:
                                  preset.type === "image"
                                    ? `url("${preset.thumb}")`
                                    : preset.thumb,
                              }}
                            />
                          )}
                          {preset.type === "video" && (
                            <div className="live-badge">LIVE</div>
                          )}
                          {isSelected && (
                            <div className="selected-badge">
                              <IconCheck size={14} />
                            </div>
                          )}
                        </div>
                        <span className="wallpaper-card-name">
                          {preset.name}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Live Wallpaper & Audio Settings */}
                <div className="live-audio-box">
                  <div className="live-audio-header">
                    <div className="live-audio-title">
                      <IconMusic size={16} className="audio-icon-highlight" />
                      <span>Live Wallpaper Sound & BGM</span>
                    </div>
                    <button
                      className={`pill-btn ${!isMuted ? "active" : ""}`}
                      onClick={() => {
                        const nextMuted = !isMuted;
                        setIsMuted(nextMuted);
                        if (!nextMuted) {
                          videoRef.current?.play().catch(() => {});
                          audioRef.current?.play().catch(() => {});
                        }
                      }}
                    >
                      {isMuted ? "Sound Muted" : "Sound Active"}
                    </button>
                  </div>

                  <div className="settings-row">
                    <div className="slider-label-row">
                      <label className="settings-label">
                        Soundtrack & Video Volume
                      </label>
                      <span className="slider-value">
                        {Math.round(wallpaperVolume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={wallpaperVolume}
                      onChange={(e) =>
                        setWallpaperVolume(Number(e.target.value))
                      }
                      className="settings-slider"
                    />
                  </div>

                  {bgmAudio && (
                    <div className="bgm-active-row">
                      <span className="bgm-track-label">
                        ♪ BGM: {bgmName || "Custom Audio"}
                      </span>
                      <button
                        className="bgm-remove-btn"
                        onClick={() => {
                          void deleteMediaBlob("custom_bgm").catch(() =>
                            setMediaError(
                              "Cannot remove the saved audio file.",
                            ),
                          );
                          setBgmAudio("");
                          setBgmName("");
                        }}
                        title="Stop and remove audio track"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                <div className="custom-wallpaper-box">
                  <label className="settings-label">
                    Upload Custom Video (MP4) / Music (MP3) or Image
                  </label>
                  <div className="custom-url-row">
                    <input
                      type="text"
                      className="settings-input"
                      placeholder="https://example.com/live-wallpaper.mp4 or image.jpg"
                      value={customWallpaperUrl}
                      onChange={(e) => setCustomWallpaperUrl(e.target.value)}
                    />
                    <button
                      className="settings-btn-primary"
                      onClick={() => {
                        const url = customWallpaperUrl.trim();
                        if (url) {
                          const isVid = isVideoMedia(url);
                          const isGrad =
                            url.startsWith("linear-gradient") ||
                            url.startsWith("radial-gradient");
                          const newType = isVid
                            ? "video"
                            : isGrad
                              ? "gradient"
                              : "image";
                          setWallpaperType(newType);
                          safeLocalStorageSet(
                            "weblinux_wallpaper_type",
                            newType,
                          );
                          setWallpaper(url);
                        }
                      }}
                    >
                      Apply URL
                    </button>
                    <button
                      className="settings-btn-secondary"
                      onClick={() => fileInputRef.current?.click()}
                      title="Upload local MP4 video or image"
                    >
                      Upload Video/Image
                    </button>
                    <input
                      type="file"
                      ref={fileInputRef}
                      style={{ display: "none" }}
                      accept="image/*,video/mp4,video/webm,video/*,audio/mp3,audio/wav,audio/*"
                      onChange={handleFileUpload}
                    />
                    <button
                      className="settings-btn-secondary"
                      onClick={() => bgmFileInputRef.current?.click()}
                      title="Upload MP3 for desktop background music"
                    >
                      <IconMusic size={14} />
                      <span>Upload MP3</span>
                    </button>
                    <input
                      type="file"
                      ref={bgmFileInputRef}
                      style={{ display: "none" }}
                      accept="audio/mp3,audio/wav,audio/ogg,audio/*"
                      onChange={handleBgmUpload}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* APPEARANCE & RICE TAB */}
            {settingsTab === "appearance" && (
              <div className="settings-section">
                <div className="section-title-wrap">
                  <h3>Appearance & Hyprland Ricing</h3>
                  <p>
                    Customize accent colors, window blur intensity, and
                    transparency.
                  </p>
                </div>

                <GraphicsSetting />

                <div className="settings-row">
                  <label className="settings-label">Quick rice presets</label>
                  <div className="rice-presets">
                    {RICE_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        className="rice-preset"
                        onClick={() => {
                          setAccentColor(preset.accent);
                          setGlassOpacity(preset.opacity);
                          setGlassBlur(preset.blur);
                          setTermTextColor(preset.terminal);
                        }}
                      >
                        <span
                          className="rice-preset-swatch"
                          style={{ backgroundColor: preset.accent }}
                        />
                        <strong>{preset.name}</strong>
                        <small>{preset.description}</small>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-row">
                  <label className="settings-label">Accent Color Theme</label>
                  <div className="accent-picker-row">
                    {ACCENT_PRESETS.map((accent) => (
                      <button
                        key={accent.value}
                        className={`accent-color-btn ${accentColor === accent.value ? "selected" : ""}`}
                        style={{ backgroundColor: accent.value }}
                        onClick={() => setAccentColor(accent.value)}
                        title={accent.name}
                      >
                        {accentColor === accent.value && (
                          <IconCheck size={14} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-row">
                  <div className="slider-label-row">
                    <label className="settings-label">Frosted Glass Blur</label>
                    <span className="slider-value">{glassBlur}px</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="24"
                    step="2"
                    value={glassBlur}
                    onChange={(e) => setGlassBlur(Number(e.target.value))}
                    className="settings-slider"
                  />
                </div>

                <div className="settings-row">
                  <div className="slider-label-row">
                    <label className="settings-label">Window Opacity</label>
                    <span className="slider-value">
                      {Math.round(glassOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="0.95"
                    step="0.05"
                    value={glassOpacity}
                    onChange={(e) => setGlassOpacity(Number(e.target.value))}
                    className="settings-slider"
                  />
                </div>
              </div>
            )}

            {settingsTab === "keyboard" && (
              <KeyboardSettings model={shortcuts} />
            )}

            {/* TERMINAL CONFIG TAB */}
            {settingsTab === "terminal" && (
              <div className="settings-section">
                <div className="section-title-wrap">
                  <h3>Terminal Configuration</h3>
                  <p>
                    Customize command text color, typography, and shell
                    environment.
                  </p>
                </div>

                {/* Command / Text Color Selection */}
                <div className="settings-row">
                  <label className="settings-label">
                    Command & Terminal Text Color
                  </label>
                  <div className="term-color-picker-row">
                    {TERMINAL_COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        className={`term-color-btn ${termTextColor === preset.value ? "selected" : ""}`}
                        style={{
                          backgroundColor: preset.value,
                          boxShadow:
                            termTextColor === preset.value
                              ? `0 0 12px ${preset.glow}`
                              : "none",
                        }}
                        onClick={() => setTermTextColor(preset.value)}
                        title={`${preset.name} (${preset.value})`}
                      >
                        {termTextColor === preset.value && (
                          <IconCheck size={14} />
                        )}
                      </button>
                    ))}
                    <label
                      className="term-color-custom-btn"
                      title="Pick custom command color"
                    >
                      <input
                        type="color"
                        value={termTextColor}
                        onChange={(e) => setTermTextColor(e.target.value)}
                        className="term-color-input-native"
                      />
                      <span className="term-color-custom-label">Custom</span>
                    </label>
                  </div>
                </div>

                {/* Live Command Text Preview */}
                <div className="settings-row">
                  <label className="settings-label">Live Command Preview</label>
                  <div className="term-preview-box">
                    <div className="term-preview-header">
                      <span className="term-preview-dot red" />
                      <span className="term-preview-dot yellow" />
                      <span className="term-preview-dot green" />
                      <span className="term-preview-title">
                        user@ricedos: ~
                      </span>
                    </div>
                    <div
                      className="term-preview-body"
                      style={{ color: termTextColor }}
                    >
                      <div>
                        <span style={{ color: "#7aa2f7" }}>user@ricedos</span>:
                        <span style={{ color: "#7dcfff" }}>~</span>${" "}
                        <span style={{ color: termTextColor, fontWeight: 600 }}>
                          ricefetch
                        </span>
                      </div>
                      <div style={{ opacity: 0.85, marginTop: "4px" }}>
                        Linux 6.8.12 i686 · Debian 10
                      </div>
                      <div style={{ opacity: 0.85 }}>
                        v86 x86 PC • real PTY shell
                      </div>
                      <div style={{ marginTop: "4px" }}>
                        <span style={{ color: "#7aa2f7" }}>user@ricedos</span>:
                        <span style={{ color: "#7dcfff" }}>~</span>${" "}
                        <span
                          className="term-preview-cursor"
                          style={{ backgroundColor: termTextColor }}
                        >
                          &nbsp;
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="settings-row">
                  <label className="settings-label">Terminal Font Size</label>
                  <div className="font-size-options">
                    {[11, 12, 13, 14, 16].map((size) => (
                      <button
                        key={size}
                        className={`pill-btn ${fontSize === size ? "active" : ""}`}
                        onClick={() => setFontSize(size)}
                      >
                        {size}px
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-row">
                  <label className="settings-label">Terminal Font Family</label>
                  <div className="font-family-badge">
                    JetBrains Mono, Menlo, Courier New, monospace
                  </div>
                </div>

                <div className="settings-row">
                  <label className="settings-label">
                    Active Shell Instances
                  </label>
                  <div className="active-terminals-stat">
                    {windows.filter((w) => w.kind === "terminal").length}{" "}
                    terminal windows currently open
                  </div>
                </div>
              </div>
            )}

            {/* SYSTEM SPECS TAB */}
            {settingsTab === "system" && (
              <div className="settings-section">
                <AccountSettings username={username} onLock={onLock} />
                <div className="section-title-wrap">
                  <h3>System</h3>
                  <p>
                    A real Linux kernel on an emulated x86 PC, running in this
                    browser tab. Nothing runs on a server.
                  </p>
                </div>
                <MachinePanel terminals={windows.filter((w) => w.kind === "terminal").length} />

                <StoragePanel />
                <NetworkPanel />

                <div className="specs-actions">
                  <button
                    className="settings-btn-secondary"
                    onClick={() => {
                      Object.keys(localStorage)
                        .filter((key) => key.startsWith("weblinux_"))
                        .forEach((key) => localStorage.removeItem(key));
                      window.location.reload();
                    }}
                  >
                    <IconRefresh size={14} />
                    <span>Reset Desktop to Default</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const GRAPHICS_OPTIONS: { id: GraphicsPreference; label: string; note: string }[] = [
  { id: "auto", label: "Auto", note: "Chosen from this device's hardware" },
  { id: "quality", label: "Quality", note: "Blur on every window and panel" },
  { id: "balanced", label: "Balanced", note: "Blur only on the focused window" },
  { id: "performance", label: "Performance", note: "No blur, still wallpaper" },
];

function GraphicsSetting() {
  const { preference, level, setPreference } = useGraphics();
  return (
    <div className="settings-row">
      <label className="settings-label">
        Graphics quality <span className="graphics-current">Using {level}{preference === "auto" ? ` (auto → ${detectGraphics()})` : ""}</span>
      </label>
      <div className="graphics-options" role="radiogroup" aria-label="Graphics quality">
        {GRAPHICS_OPTIONS.map((option) => (
          <button
            key={option.id}
            role="radio"
            aria-checked={preference === option.id}
            className={`graphics-option ${preference === option.id ? "selected" : ""}`}
            onClick={() => setPreference(option.id)}
          >
            <strong>{option.label}</strong>
            <small>{option.note}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

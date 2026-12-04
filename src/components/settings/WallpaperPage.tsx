import { useRef, useState } from "react";
import { Check, Music, Upload } from "lucide-react";
import type { usePersonalization } from "../../workspace/usePersonalization";
import { isVideoMedia, WALLPAPER_PRESETS } from "../../workspace/presets";
import { deleteMediaBlob, safeLocalStorageSet } from "../../idbMedia";
import { Button, Group, Message, Page, Row, Slider, Toggle } from "./ui";

export function WallpaperPage({ model }: { model: ReturnType<typeof usePersonalization> }) {
  const {
    wallpaper, setWallpaper, wallpaperType, setWallpaperType, bgmAudio, setBgmAudio, bgmName, setBgmName,
    isMuted, setIsMuted, wallpaperVolume, setWallpaperVolume, mediaError, setMediaError,
    fileInputRef, bgmFileInputRef, videoRef, audioRef, handleFileUpload, handleBgmUpload,
  } = model;
  const [url, setUrl] = useState("");
  const preset = WALLPAPER_PRESETS.find((p) => p.value === wallpaper);
  const isGradient = wallpaperType === "gradient" || wallpaper.startsWith("linear-gradient") || wallpaper.startsWith("radial-gradient");
  const isVideo = !isGradient && isVideoMedia(wallpaper, wallpaperType);
  const choose = (value: string, type: "video" | "image" | "gradient") => {
    setWallpaper(value);
    setWallpaperType(type);
    safeLocalStorageSet("weblinux_wallpaper_type", type);
  };
  const applyUrl = () => {
    const value = url.trim();
    if (!value) return;
    choose(value, isVideoMedia(value) ? "video" : /^(linear|radial)-gradient/.test(value) ? "gradient" : "image");
    setUrl("");
  };
  const previewVideo = useRef<HTMLVideoElement>(null);
  return (
    <Page title="Wallpaper" subtitle="Still images, live video wallpapers with sound, or flat gradients.">
      <div className="st-wall-hero">
        <div className="st-wall-current">
          {isVideo ? <video ref={previewVideo} src={wallpaper} muted loop autoPlay playsInline />
            : <div style={{ background: isGradient ? wallpaper : `url("${wallpaper}") center / cover` }} />}
          {isVideo && <span className="st-live">LIVE</span>}
        </div>
        <div className="st-wall-meta">
          <strong>{preset?.name ?? (wallpaper.startsWith("blob:") || wallpaper.startsWith("idb:") ? "Your upload" : "Custom")}</strong>
          <small>{isVideo ? "Live video wallpaper" : isGradient ? "Gradient" : "Image"}</small>
          <div className="st-wall-actions">
            <Button onClick={() => fileInputRef.current?.click()}><Upload size={13} /> Upload image or video…</Button>
          </div>
        </div>
      </div>
      <input type="file" ref={fileInputRef} hidden accept="image/*,video/*" onChange={handleFileUpload} />
      <input type="file" ref={bgmFileInputRef} hidden accept="audio/*" onChange={handleBgmUpload} />
      <Message text={mediaError} tone="error" />

      <Group title="Collection">
        <div className="st-walls">
          {WALLPAPER_PRESETS.map((item) => (
            <button key={item.id} className={`st-wall ${wallpaper === item.value ? "on" : ""}`} onClick={() => choose(item.value, item.type as "video" | "image" | "gradient")} title={item.name}>
              <span className="st-wall-thumb" style={{ background: item.type === "gradient" ? item.thumb : `url("${item.thumb}") center / cover` }}>
                {item.type === "video" && <span className="st-live">LIVE</span>}
                {wallpaper === item.value && <span className="st-wall-check"><Check size={12} strokeWidth={3} /></span>}
              </span>
              <span className="st-wall-name">{item.name}</span>
            </button>
          ))}
        </div>
      </Group>

      <Group title="From the web" footer="An image or MP4/WebM address, or a CSS gradient such as linear-gradient(135deg, #1a1b26, #24283b).">
        <Row label="Address" stacked>
          <form className="st-inline-form" onSubmit={(e) => { e.preventDefault(); applyUrl(); }}>
            <input className="st-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… or linear-gradient(…)" spellCheck={false} />
            <Button type="submit" kind="primary" disabled={!url.trim()}>Apply</Button>
          </form>
        </Row>
      </Group>

      <Group title="Sound" footer="Video wallpapers can play their own soundtrack; background music plays with any wallpaper.">
        <Row label="Play sound" detail={isMuted ? "Muted" : "On"}>
          <Toggle label="Play wallpaper sound" checked={!isMuted} onChange={(on) => {
            setIsMuted(!on);
            if (on) { videoRef.current?.play().catch(() => {}); audioRef.current?.play().catch(() => {}); }
          }} />
        </Row>
        <Row label="Volume">
          <Slider label="Volume" value={wallpaperVolume} min={0} max={1} step={0.05} onChange={setWallpaperVolume} format={(v) => `${Math.round(v * 100)}%`} />
        </Row>
        <Row label="Background music" detail={bgmAudio ? bgmName || "Custom track" : "None"} icon={Music} tint="#f472b6">
          {bgmAudio ? (
            <Button onClick={() => {
              void deleteMediaBlob("custom_bgm").catch(() => setMediaError("Cannot remove the saved audio file."));
              setBgmAudio("");
              setBgmName("");
            }}>Remove</Button>
          ) : <Button onClick={() => bgmFileInputRef.current?.click()}>Choose audio…</Button>}
        </Row>
      </Group>
    </Page>
  );
}

import { useState, useRef, useEffect } from "react";
import {
  saveMediaBlob,
  getMediaBlob,
  safeLocalStorageSet,
  safeLocalStorageGet,
} from "../idbMedia";
import { isVideoMedia } from "./presets";
import { HAUNTED, HAUNTED_WALLPAPER } from "./haunted";
export type SettingsTab = "appearance" | "wallpaper" | "terminal" | "keyboard" | "network" | "storage" | "about" | "account";

export function usePersonalization() {
  // Settings & Rice State
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [wallpaper, setWallpaper] = useState<string>(
    () => safeLocalStorageGet("weblinux_wallpaper") || HAUNTED_WALLPAPER,
  );
  const [wallpaperType, setWallpaperType] = useState<
    "video" | "image" | "gradient"
  >(() => {
    const savedType = safeLocalStorageGet("weblinux_wallpaper_type");
    if (
      savedType === "video" ||
      savedType === "image" ||
      savedType === "gradient"
    ) {
      return savedType;
    }
    const savedWp =
      safeLocalStorageGet("weblinux_wallpaper") || HAUNTED_WALLPAPER;
    if (isVideoMedia(savedWp)) return "video";
    if (
      savedWp.startsWith("linear-gradient") ||
      savedWp.startsWith("radial-gradient")
    )
      return "gradient";
    return "image";
  });
  const [bgmAudio, setBgmAudio] = useState<string>(
    () => safeLocalStorageGet("weblinux_bgm") || "",
  );
  const [bgmName, setBgmName] = useState<string>(
    () => safeLocalStorageGet("weblinux_bgm_name") || "",
  );
  // Browsers only permit reliable video autoplay when it starts muted.
  // A deliberate tray/settings click can turn sound on for this session.
  const [isMuted, setIsMuted] = useState(true);
  const [wallpaperVolume, setWallpaperVolume] = useState<number>(() => {
    const saved = safeLocalStorageGet("weblinux_vol");
    const value = Number(saved);
    return saved !== null && Number.isFinite(value)
      ? Math.max(0, Math.min(1, value))
      : 0.8;
  });
  const [accentColor, setAccentColor] = useState<string>(
    () => safeLocalStorageGet("weblinux_accent") || HAUNTED.accent,
  );
  const [glassOpacity, setGlassOpacity] = useState<number>(() => {
    const saved = safeLocalStorageGet("weblinux_opacity");
    if (saved === null) return HAUNTED.opacity;
    const num = Number(saved);
    return Number.isFinite(num) ? Math.min(0.95, Math.max(0.05, num)) : 0.25;
  });
  const [glassBlur, setGlassBlur] = useState<number>(() => {
    const saved = safeLocalStorageGet("weblinux_blur");
    if (saved === null) return HAUNTED.blur;
    const num = Number(saved);
    return Number.isFinite(num) ? Math.min(24, Math.max(0, num)) : 12;
  });
  const [fontSize, setFontSize] = useState<number>(
    () => Number(safeLocalStorageGet("weblinux_fontsize")) || 13,
  );
  const [termTextColor, setTermTextColor] = useState<string>(
    () => safeLocalStorageGet("weblinux_term_textcolor") || HAUNTED.terminal,
  );
  const [mediaError, setMediaError] = useState("");
  const [customWallpaperUrl, setCustomWallpaperUrl] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgmFileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  // Sync video audio/mute/volume & ensure continuous playback
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    vid.volume = wallpaperVolume;
    vid.muted = isMuted;

    // Ensure video is playing
    const playPromise = vid.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        // If unmuted autoplay blocked by browser policy, fallback to muted playback
        if (!vid.muted) {
          vid.muted = true;
          setIsMuted(true);
          vid.play().catch(() => {});
        }
      });
    }
  }, [wallpaperVolume, isMuted, wallpaper, wallpaperType]);

  // Sync BGM audio/mute/volume
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = wallpaperVolume;
      audioRef.current.muted = isMuted;
      if (!isMuted) {
        audioRef.current.play().catch(() => {});
      }
    }
  }, [wallpaperVolume, isMuted, bgmAudio]);

  useEffect(
    () => () => {
      if (wallpaper.startsWith("blob:")) URL.revokeObjectURL(wallpaper);
    },
    [wallpaper],
  );
  useEffect(
    () => () => {
      if (bgmAudio.startsWith("blob:")) URL.revokeObjectURL(bgmAudio);
    },
    [bgmAudio],
  );
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      try {
        if (
          safeLocalStorageGet("weblinux_wallpaper") === "idb:custom_wallpaper"
        ) {
          const blob = await getMediaBlob("custom_wallpaper");
          if (!cancelled) {
            if (blob) {
              setWallpaperType(
                blob.type.startsWith("video/") ? "video" : "image",
              );
              setWallpaper(URL.createObjectURL(blob));
            } else {
              setWallpaper("/wallpaper.jpeg");
              setWallpaperType("image");
            }
          }
        }
        if (safeLocalStorageGet("weblinux_bgm") === "idb:custom_bgm") {
          const blob = await getMediaBlob("custom_bgm");
          if (!cancelled) setBgmAudio(blob ? URL.createObjectURL(blob) : "");
        }
      } catch (e) {
        if (!cancelled)
          setMediaError(
            "Cannot restore saved media. Please upload the file again.",
          );
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  // Safe Persistence
  useEffect(() => {
    if (!wallpaper.startsWith("blob:") && !wallpaper.startsWith("data:")) {
      safeLocalStorageSet("weblinux_wallpaper", wallpaper);
    }
  }, [wallpaper]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_wallpaper_type", wallpaperType);
  }, [wallpaperType]);

  useEffect(() => {
    if (!bgmAudio.startsWith("blob:") && !bgmAudio.startsWith("data:")) {
      safeLocalStorageSet("weblinux_bgm", bgmAudio);
    }
  }, [bgmAudio]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_bgm_name", bgmName);
  }, [bgmName]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_vol", wallpaperVolume.toString());
  }, [wallpaperVolume]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_accent", accentColor);
  }, [accentColor]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_opacity", glassOpacity.toString());
  }, [glassOpacity]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_blur", glassBlur.toString());
  }, [glassBlur]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_fontsize", fontSize.toString());
  }, [fontSize]);

  useEffect(() => {
    safeLocalStorageSet("weblinux_term_textcolor", termTextColor);
  }, [termTextColor]);

  /**
   * Handles user file uploads for custom wallpapers (image/video) or audio tracks.
   *
   * STORAGE PIPELINE:
   * - Detects MIME type and file extensions (audio vs video vs image).
   * - Generates an in-memory Object URL (`URL.createObjectURL(file)`) for instant UI response.
   * - Persists raw binary Blobs asynchronously to IndexedDB via `saveMediaBlob()`.
   * - Writes a pointer reference string (`idb:custom_wallpaper`) to localStorage,
   *   completely circumventing the 5MB browser localStorage quota limit.
   *
   * @param {React.ChangeEvent<HTMLInputElement>} e - File input change event.
   */
  const storeUpload = async (file: File, audio = false) => {
    setMediaError("");
    try {
      const isAudio = audio || file.type.startsWith("audio/");
      const key = isAudio ? "custom_bgm" : "custom_wallpaper";
      await saveMediaBlob(key, file);
      const url = URL.createObjectURL(file);
      if (isAudio) {
        safeLocalStorageSet("weblinux_bgm", "idb:custom_bgm");
        setBgmAudio(url);
        setBgmName(file.name);
        setIsMuted(false);
      } else {
        safeLocalStorageSet("weblinux_wallpaper", "idb:custom_wallpaper");
        setWallpaperType(file.type.startsWith("video/") ? "video" : "image");
        setWallpaper(url);
      }
    } catch (e) {
      setMediaError(
        "Cannot save this media file. Browser storage may be full.",
      );
    }
  };
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void storeUpload(file);
    e.target.value = "";
  };
  const handleBgmUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void storeUpload(file, true);
    e.target.value = "";
  };

  return {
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
    storeUpload,
    customWallpaperUrl,
    setCustomWallpaperUrl,
    fileInputRef,
    bgmFileInputRef,
    videoRef,
    audioRef,
    handleFileUpload,
    handleBgmUpload,
  };
}

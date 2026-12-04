import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LinuxRuntime, type FileEntry } from "../../LinuxRuntime";
import { docMarkup, docVisual, folderMarkup, folderVisual } from "../../workspace/fileIcons";

export const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
const MIME: Record<string, string> = { svg: "image/svg+xml", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", ico: "image/x-icon" };
const THUMB_LIMIT = 12 * 1024 * 1024;
export const isExecutable = (entry: FileEntry) => !entry.directory && /x/.test(entry.mode.slice(1, 10));
const isLive = (path: string) => /^\/(dev|proc|sys|run)(\/|$)/.test(path);

// ---- Thumbnails: image files from Linux, cached as object URLs (LRU) ------------------
const thumbs = new Map<string, string>();
const loading = new Map<string, Promise<string | null>>();
let running = 0;
const waiting: (() => void)[] = [];
const slot = () => new Promise<void>((resolve) => { if (running < 3) { running++; resolve(); } else waiting.push(() => { running++; resolve(); }); });
const release = () => { running--; waiting.shift()?.(); };

export function thumbnail(entry: FileEntry): Promise<string | null> {
  if (entry.directory || !IMAGE.test(entry.name) || entry.size > THUMB_LIMIT || entry.size === 0 || isLive(entry.path)) return Promise.resolve(null);
  const key = `${entry.path}:${entry.modified}:${entry.size}`;
  const hit = thumbs.get(key);
  if (hit) { thumbs.delete(key); thumbs.set(key, hit); return Promise.resolve(hit); }
  const pending = loading.get(key);
  if (pending) return pending;
  const job = (async () => {
    await slot();
    try {
      const blob = await LinuxRuntime.getInstance().download(entry.path);
      const ext = entry.name.split(".").pop()!.toLowerCase();
      const url = URL.createObjectURL(new Blob([blob], { type: MIME[ext] ?? "application/octet-stream" }));
      thumbs.set(key, url);
      for (const [old, oldUrl] of thumbs) {
        if (thumbs.size <= 160) break;
        thumbs.delete(old);
        URL.revokeObjectURL(oldUrl);
      }
      return url;
    } catch { return null; }
    finally { release(); loading.delete(key); }
  })();
  loading.set(key, job);
  return job;
}

/** Folder or document icon; image files show a real thumbnail once scrolled into view. */
export function FileIcon({ entry, size, thumb = false }: { entry: FileEntry; size: number; thumb?: boolean }) {
  const uid = `fi${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const markup = useMemo(() => entry.directory
    ? folderMarkup(folderVisual(entry.path, entry.symlink), uid)
    : docMarkup(docVisual(entry.name, { link: entry.symlink, executable: isExecutable(entry), path: entry.path }), uid), [entry.path, entry.name, entry.directory, entry.symlink, entry.mode, uid]);
  const [url, setUrl] = useState<string | null>(null);
  const host = useRef<HTMLSpanElement>(null);
  const wantsThumb = thumb && !entry.directory && IMAGE.test(entry.name);
  useEffect(() => {
    setUrl(null);
    if (!wantsThumb || !host.current) return;
    let live = true;
    const observer = new IntersectionObserver((records) => {
      if (!records.some((r) => r.isIntersecting)) return;
      observer.disconnect();
      void thumbnail(entry).then((value) => { if (live) setUrl(value); });
    }, { rootMargin: "200px" });
    observer.observe(host.current);
    return () => { live = false; observer.disconnect(); };
  }, [wantsThumb, entry.path, entry.modified, entry.size]);
  return (
    <span ref={host} className="fx-icon" style={{ width: size, height: size }} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} className="fx-thumb" />
        : <svg width={size} height={size} viewBox="0 0 64 64" dangerouslySetInnerHTML={{ __html: markup }} />}
    </span>
  );
}

/** Human file kind, as Finder's "Kind" column shows it. */
export function kindLabel(entry: FileEntry) {
  if (entry.directory) return entry.symlink ? "Folder alias" : "Folder";
  const visual = docVisual(entry.name, { executable: isExecutable(entry), path: entry.path });
  const ext = entry.name.includes(".") ? entry.name.split(".").pop()!.toUpperCase() : "";
  const names: Record<string, string> = {
    text: "Plain text", markdown: "Markdown", image: `${ext} image`, video: `${ext} video`, audio: `${ext} audio`, pdf: "PDF document",
    archive: `${ext} archive`, binary: "Executable", database: "SQLite database", package: `${ext} package`, font: "Font", web: "HTML document",
    device: "Device", unknown: ext ? `${ext} file` : "Document",
  };
  const kind = visual.kind === "code" ? `${visual.label === "{ }" ? "JSON" : visual.label} source` : names[visual.kind];
  return entry.symlink ? `${kind} (link)` : kind;
}

export const formatSize = (n: number) => n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`;

export function formatDate(seconds: number) {
  if (!seconds) return "—";
  const date = new Date(seconds * 1000), now = new Date();
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return `Today at ${time}`;
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday at ${time}`;
  return date.toLocaleDateString([], { day: "numeric", month: "short", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" }) + ` at ${time}`;
}

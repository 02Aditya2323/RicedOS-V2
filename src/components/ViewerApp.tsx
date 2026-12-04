import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Code2, Download, FileQuestion, Maximize2, Minimize2 } from "lucide-react";
import { LinuxRuntime } from "../LinuxRuntime";
import { renderMarkdown } from "../workspace/markdown";
import { saveBlob } from "../workspace/download";

const TYPES: Record<string, [kind: ViewKind, mime: string]> = {
  png: ["image", "image/png"], jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"], gif: ["image", "image/gif"],
  webp: ["image", "image/webp"], avif: ["image", "image/avif"], bmp: ["image", "image/bmp"], ico: ["image", "image/x-icon"],
  svg: ["image", "image/svg+xml"],
  mp4: ["video", "video/mp4"], m4v: ["video", "video/mp4"], webm: ["video", "video/webm"], ogv: ["video", "video/ogg"], mov: ["video", "video/quicktime"],
  mp3: ["audio", "audio/mpeg"], wav: ["audio", "audio/wav"], ogg: ["audio", "audio/ogg"], oga: ["audio", "audio/ogg"], flac: ["audio", "audio/flac"],
  m4a: ["audio", "audio/mp4"], aac: ["audio", "audio/aac"], opus: ["audio", "audio/opus"],
  pdf: ["pdf", "application/pdf"],
  md: ["markdown", "text/markdown"], markdown: ["markdown", "text/markdown"],
  html: ["html", "text/html"], htm: ["html", "text/html"],
};
type ViewKind = "image" | "video" | "audio" | "pdf" | "markdown" | "html";
const extension = (path: string) => path.split("/").pop()!.split(".").pop()!.toLowerCase();
/** Files the Viewer shows (anything else opens in Code). */
export const viewable = (path: string) => extension(path) in TYPES;
const MAX_BYTES = 256 * 1024 * 1024;

export function ViewerApp({ path: initialPath, onTitle, onEdit }: { path: string; onTitle: (title: string) => void; onEdit: (path: string) => void }) {
  const runtime = LinuxRuntime.getInstance();
  const [path, setPath] = useState(initialPath);
  const [state, setState] = useState<{ url: string; text: string; error: string; size: number }>({ url: "", text: "", error: "", size: 0 });
  const [siblings, setSiblings] = useState<string[]>([]);
  const [actual, setActual] = useState(false);
  const [kind, mime] = TYPES[extension(path)] ?? [null, ""];
  const name = path.split("/").pop() || path;

  useEffect(() => {
    let url = "";
    let cancelled = false;
    setState({ url: "", text: "", error: "", size: 0 });
    onTitle(name);
    void (async () => {
      try {
        const blob = await runtime.download(path);
        if (cancelled) return;
        if (blob.size > MAX_BYTES) throw new Error("This file is larger than 256 MiB.");
        if (kind === "markdown" || kind === "html") setState({ url: "", text: await blob.text(), error: "", size: blob.size });
        else {
          url = URL.createObjectURL(new Blob([blob], { type: mime }));
          setState({ url, text: "", error: "", size: blob.size });
        }
      } catch (error) {
        if (!cancelled) setState({ url: "", text: "", error: error instanceof Error ? error.message : String(error), size: 0 });
      }
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [path]);

  // Arrow keys and buttons step through the other images in the same folder.
  useEffect(() => {
    if (kind !== "image") { setSiblings([]); return; }
    const folder = path.slice(0, path.lastIndexOf("/")) || "/";
    runtime.listDirectory(folder).then(
      (entries) => setSiblings(entries.filter((e) => !e.directory && TYPES[extension(e.name)]?.[0] === "image").map((e) => e.path).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))),
      () => setSiblings([]),
    );
  }, [path, kind]);
  const index = siblings.indexOf(path);
  const step = (delta: number) => { if (siblings.length > 1) setPath(siblings[(index + delta + siblings.length) % siblings.length]); };

  const markdown = useMemo(() => (kind === "markdown" ? renderMarkdown(state.text) : ""), [kind, state.text]);
  const save = async () => saveBlob(await runtime.download(path), name);

  return (
    <div className="rapp viewer-app" tabIndex={0} onKeyDown={(e) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); }}>
      <div className="rapp-toolbar">
        {siblings.length > 1 && <>
          <button onClick={() => step(-1)} aria-label="Previous image"><ChevronLeft size={15} /></button>
          <button onClick={() => step(1)} aria-label="Next image"><ChevronRight size={15} /></button>
        </>}
        <span className="rapp-title" title={path}>{path}</span>
        {siblings.length > 1 && <span className="rapp-meta">{index + 1} / {siblings.length}</span>}
        {state.size > 0 && <span className="rapp-meta">{state.size < 1048576 ? `${(state.size / 1024).toFixed(1)} KB` : `${(state.size / 1048576).toFixed(1)} MB`}</span>}
        {kind === "image" && <button onClick={() => setActual((a) => !a)} aria-label={actual ? "Fit to window" : "Actual size"} title={actual ? "Fit to window" : "Actual size"}>{actual ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>}
        {(kind === "markdown" || kind === "html") && <button onClick={() => onEdit(path)} title="Edit in Code"><Code2 size={14} /> Edit</button>}
        <button onClick={save} title="Download to this computer" aria-label="Download"><Download size={14} /></button>
      </div>
      <div className={`viewer-stage kind-${kind ?? "none"}`}>
        {state.error ? <div className="rapp-empty"><FileQuestion size={30} /><strong>Could not open {name}</strong><p>{state.error}</p></div>
          : !kind ? <div className="rapp-empty"><FileQuestion size={30} /><strong>No viewer for this file type</strong><button onClick={() => onEdit(path)}><Code2 size={14} /> Open in Code</button></div>
          : !state.url && !state.text && kind !== "markdown" && kind !== "html" ? <div className="rapp-empty"><span className="rapp-spinner" />Loading…</div>
          : kind === "image" ? <img src={state.url} alt={name} className={actual ? "actual" : ""} onClick={() => setActual((a) => !a)} />
          : kind === "video" ? <video src={state.url} controls autoPlay />
          : kind === "audio" ? <div className="viewer-audio"><strong>{name}</strong><audio src={state.url} controls autoPlay /></div>
          : kind === "pdf" ? <iframe src={state.url} title={name} />
          : kind === "markdown" ? <article className="viewer-markdown" dangerouslySetInnerHTML={{ __html: markdown }} />
          : <iframe sandbox="" srcDoc={state.text} title={name} className="viewer-html" />}
      </div>
    </div>
  );
}

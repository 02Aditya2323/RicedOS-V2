import { useEffect, useMemo, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { LinuxRuntime, type FileEntry } from "../../LinuxRuntime";
import { renderMarkdown } from "../../workspace/markdown";
import { FileIcon, formatDate, formatSize, IMAGE, kindLabel } from "./FileIcon";

const MEDIA: Record<string, string> = {
  mp4: "video/mp4", webm: "video/webm", m4v: "video/mp4", mov: "video/quicktime", ogv: "video/ogg",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", opus: "audio/opus",
  pdf: "application/pdf",
};
const TEXT_LIMIT = 256 * 1024;
const MEDIA_LIMIT = 200 * 1024 * 1024;

type Content =
  | { kind: "loading" }
  | { kind: "image" | "video" | "audio" | "pdf"; url: string }
  | { kind: "text" | "markdown"; text: string; truncated: boolean }
  | { kind: "none"; note: string };

/** Space bar preview, like Finder's Quick Look: images, media, PDF, Markdown and text. */
export function QuickLook({ entry, count, onClose, onOpen }: { entry: FileEntry; count?: number; onClose: () => void; onOpen: () => void }) {
  const [content, setContent] = useState<Content>({ kind: "loading" });
  const ext = entry.name.includes(".") ? entry.name.split(".").pop()!.toLowerCase() : "";
  useEffect(() => {
    let url = "";
    let live = true;
    setContent({ kind: "loading" });
    void (async () => {
      if (entry.directory) { setContent({ kind: "none", note: count === undefined ? "Folder" : `${count} item${count === 1 ? "" : "s"}` }); return; }
      try {
        const media = MEDIA[ext];
        if (IMAGE.test(entry.name) || media) {
          if (entry.size > MEDIA_LIMIT) { setContent({ kind: "none", note: "Too large to preview here." }); return; }
          const blob = await LinuxRuntime.getInstance().download(entry.path);
          if (!live) return;
          url = URL.createObjectURL(new Blob([blob], { type: media ?? (ext === "svg" ? "image/svg+xml" : `image/${ext === "jpg" ? "jpeg" : ext}`) }));
          setContent({ kind: IMAGE.test(entry.name) ? "image" : media === "application/pdf" ? "pdf" : media.startsWith("video") ? "video" : "audio", url });
          return;
        }
        const blob = await LinuxRuntime.getInstance().download(entry.path);
        if (!live) return;
        const bytes = new Uint8Array(await blob.slice(0, TEXT_LIMIT).arrayBuffer());
        // Binary files contain NUL bytes early on; show their icon instead of noise.
        if (bytes.subarray(0, 4096).includes(0)) { setContent({ kind: "none", note: kindLabel(entry) }); return; }
        const text = new TextDecoder().decode(bytes);
        setContent({ kind: /^(md|markdown)$/.test(ext) ? "markdown" : "text", text, truncated: blob.size > TEXT_LIMIT });
      } catch (error) {
        if (live) setContent({ kind: "none", note: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [entry.path, entry.modified, entry.size]);
  const markdown = useMemo(() => (content.kind === "markdown" ? renderMarkdown(content.text) : ""), [content]);

  return (
    <div className="fx-ql-shade" onClick={onClose}>
      <div className={`fx-ql kind-${content.kind}`} role="dialog" aria-label={`Quick Look: ${entry.name}`} onClick={(e) => e.stopPropagation()}>
        <header className="fx-ql-bar">
          <button onClick={onClose} aria-label="Close Quick Look" title="Close (Space)"><X size={14} /></button>
          <span title={entry.path}>{entry.name}</span>
          <button onClick={onOpen} title="Open"><ExternalLink size={13} /> Open</button>
        </header>
        <div className="fx-ql-body">
          {content.kind === "loading" && <div className="fx-ql-empty"><span className="rapp-spinner" /></div>}
          {content.kind === "image" && <img src={content.url} alt={entry.name} />}
          {content.kind === "video" && <video src={content.url} controls autoPlay />}
          {content.kind === "audio" && <div className="fx-ql-empty"><FileIcon entry={entry} size={128} /><audio src={content.url} controls autoPlay /></div>}
          {content.kind === "pdf" && <iframe src={content.url} title={entry.name} />}
          {content.kind === "markdown" && <article className="viewer-markdown" dangerouslySetInnerHTML={{ __html: markdown }} />}
          {content.kind === "text" && <pre className="fx-ql-text">{content.text}{content.truncated ? "\n\n… (first 256 KB)" : ""}</pre>}
          {content.kind === "none" && (
            <div className="fx-ql-empty">
              <FileIcon entry={entry} size={128} />
              <strong>{entry.name}</strong>
              <small>{content.note}{entry.directory ? "" : ` · ${formatSize(entry.size)}`} · {formatDate(entry.modified)}</small>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

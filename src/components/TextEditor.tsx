import { useState, useEffect } from "react";
import { LinuxRuntime } from "../LinuxRuntime";
import { safeLocalStorageSet } from "../idbMedia";
import type { CloseGuard } from "../workspace/useDesktop";
export function TextEditor({
  path,
  createIfMissing = false,
  registerClose,
}: {
  path: string;
  createIfMissing?: boolean;
  registerClose: (fn: CloseGuard) => () => void;
}) {
  const [text, setText] = useState(""),
    [effectivePath, setEffectivePath] = useState(path),
    [saved, setSaved] = useState(""),
    [revision, setRevision] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false);
  const dirty = text !== saved,
    runtime = LinuxRuntime.getInstance();
  const load = async () => {
    setBusy(true);
    setError("");
    try {
      const file = createIfMissing
        ? await runtime.readOrCreateFile(path)
        : await runtime.readFile(path);
      setText(file.text);
      setSaved(file.text);
      setRevision(file.revision);
      setEffectivePath(file.path || path);
      if (createIfMissing && file.path)
        safeLocalStorageSet("weblinux_notes_path", file.path);
      setLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, [path]);
  useEffect(
    () =>
      registerClose(
        () => !dirty || confirm("Discard unsaved changes to this file?"),
      ),
    [dirty, registerClose],
  );
  useEffect(() => {
    if (!dirty) return;
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);
  const save = async () => {
    if (!loaded || busy) return;
    setBusy(true);
    setError("");
    const snapshot = text;
    try {
      const result = await runtime.writeFile(effectivePath, snapshot, revision);
      setRevision(result.revision);
      setSaved(snapshot);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="editor-app"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "s") {
          e.preventDefault();
          void save();
        }
      }}
    >
      <div className="editor-toolbar">
        <span title={effectivePath}>
          {effectivePath}
          {dirty ? " • Unsaved" : ""}
        </span>
        <button
          disabled={busy || !loaded || !dirty}
          onClick={() => void save()}
        >
          Save
        </button>
        <button
          disabled={busy}
          onClick={() => {
            if (!dirty || confirm("Discard unsaved changes and reload?"))
              void load();
          }}
        >
          Reload
        </button>
      </div>
      {error && (
        <div role="alert" className="app-error">
          {error}
        </div>
      )}
      {createIfMissing && effectivePath.startsWith("/tmp/") && (
        <div className="editor-location-note" role="status">
          Home is not writable for Notes. This note is saved in the Linux /tmp folder; download a copy before clearing browser data.
        </div>
      )}
      {loaded ? (
        <textarea
          aria-label={`Edit ${effectivePath}`}
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
        />
      ) : (
        <p className="app-empty">
          {busy
            ? "Opening file…"
            : "This file cannot be edited. Use Files to download it."}
        </p>
      )}
      <div className="editor-status">
        {busy ? "Working…" : dirty ? "Unsaved changes" : "Saved"} · UTF-8 ·{" "}
        {text.split("\n").length} lines · Ctrl/⌘ S to save
      </div>
    </div>
  );
}

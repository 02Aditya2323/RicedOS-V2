import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CirclePlus, FileDiff, GitBranch, RefreshCw, RotateCcw } from "lucide-react";
import { LinuxRuntime, type GitChange, type GitStatus } from "../LinuxRuntime";

export function GitPanel({ folder, onOpenFile }: { folder: string; onOpenFile: (path: string) => void }) {
  const runtime = LinuxRuntime.getInstance();
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const identityDirty = useRef(false);
  const [commitMessage, setCommitMessage] = useState("");
  const [diff, setDiff] = useState<{ path: string; text: string } | null>(null);
  useEffect(() => { identityDirty.current = false; setDiff(null); setMessage(""); }, [folder]);
  const refresh = useCallback(async () => {
    try {
      const next = await runtime.gitStatus(folder);
      setStatus(next);
      setError("");
      if (!identityDirty.current) { setAuthorName(next.authorName); setAuthorEmail(next.authorEmail); }
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [runtime, folder]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const changed = () => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 350); };
    runtime.addEventListener("files", changed);
    return () => { clearTimeout(timer); runtime.removeEventListener("files", changed); };
  }, [runtime, refresh]);
  const action = async (run: () => Promise<unknown>, success: string) => {
    setBusy(true); setError(""); setMessage("");
    try { await run(); setMessage(success); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const showDiff = async (entry: GitChange, staged: boolean) => {
    if (!status) return;
    setBusy(true); setError("");
    try {
      const text = await runtime.gitDiff(status.root, entry.path, staged);
      setDiff({ path: entry.path, text: text || "No text diff. The file may be untracked or binary." });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const staged = status?.entries.filter((entry) => entry.status[0] !== " " && entry.status !== "??") || [];
  const working = status?.entries.filter((entry) => entry.status[1] !== " " || entry.status === "??") || [];
  const row = (entry: GitChange, isStaged: boolean) => <div className="git-file-row" key={`${isStaged ? "staged" : "working"}-${entry.path}`}>
    <span className="git-file-state" title={entry.status}>{entry.status.trim() || "M"}</span>
    <button className="git-file-name" title={entry.path} disabled={entry.path.endsWith("/")} onClick={() => onOpenFile(`${status!.root}/${entry.path}`)}>{entry.path}</button>
    <button title="View diff" disabled={busy} onClick={() => void showDiff(entry, isStaged)}><FileDiff size={14} /></button>
    <button title={isStaged ? "Unstage" : "Stage"} disabled={busy} onClick={() => void action(
      () => isStaged ? runtime.gitUnstage(status!.root, entry.path) : runtime.gitStage(status!.root, entry.path),
      isStaged ? "File unstaged." : "File staged.",
    )}>{isStaged ? <RotateCcw size={14} /> : <CirclePlus size={14} />}</button>
  </div>;
  return <div className="git-panel">
    <div className="git-panel-heading"><strong>SOURCE CONTROL</strong><button title="Refresh Git status" disabled={busy} onClick={() => void refresh()}><RefreshCw size={15} /></button></div>
    {status ? <>
      <div className="git-branch"><GitBranch size={15} /><span>{status.branch}</span><small>{status.entries.length} changed</small></div>
      {status.truncated && <p className="code-notice">Showing the first 400 changes. Use Terminal for the full list.</p>}
      <div className="git-group-title">STAGED CHANGES <span>{staged.length}</span></div>
      {staged.length ? staged.map((entry) => row(entry, true)) : <p className="git-empty">Nothing staged</p>}
      <div className="git-group-title">CHANGES <span>{working.length}</span></div>
      {working.length ? working.map((entry) => row(entry, false)) : <p className="git-empty">Working tree clean</p>}
      <div className="git-commit-box">
        <input value={commitMessage} onChange={(event) => setCommitMessage(event.target.value)} placeholder="Commit message" aria-label="Commit message" maxLength={200} />
        <button disabled={busy || !staged.length || !commitMessage.trim()} onClick={() => void action(async () => { await runtime.gitCommit(status.root, commitMessage); setCommitMessage(""); }, "Commit created locally.")}><Check size={14} /> Commit staged changes</button>
      </div>
      <details className="git-identity" open={!status.authorName || !status.authorEmail}>
        <summary>Commit identity for this repository</summary>
        <input value={authorName} onChange={(event) => { setAuthorName(event.target.value); identityDirty.current = true; }} placeholder="Your name" aria-label="Git author name" />
        <input value={authorEmail} onChange={(event) => { setAuthorEmail(event.target.value); identityDirty.current = true; }} placeholder="Your email" aria-label="Git author email" />
        <button disabled={busy || !authorName.trim() || !authorEmail.trim()} onClick={() => void action(async () => { await runtime.gitIdentity(status.root, authorName, authorEmail); identityDirty.current = false; }, "Identity saved in this repository.")}>Save identity</button>
      </details>
    </> : <div className="git-no-repo"><GitBranch size={24} /><p>{error || "Checking repository…"}</p>{error.includes("not installed") && <small>The bundled Debian image has no Git executable. Install Git inside Linux to use this view; its repository data will persist in the shared overlay.</small>}{error.includes("not inside a Git repository") && <button disabled={busy} onClick={() => void action(() => runtime.gitInit(folder), "Repository initialized.")}>Initialize repository here</button>}</div>}
    {status && error && <p className="code-error" role="alert">{error}</p>}
    {message && <p className="code-notice" role="status">{message}</p>}
    {diff && <div className="git-diff"><div><strong>{diff.path}</strong><button onClick={() => setDiff(null)} aria-label="Close diff">×</button></div><pre>{diff.text}</pre></div>}
  </div>;
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, Globe, RotateCw, Server, TerminalSquare } from "lucide-react";
import { LinuxRuntime, type GuestPort } from "../LinuxRuntime";
import { previewUrl } from "../workspace/guestBridge";

/** "8000/docs?x=1" or "localhost:8000/docs" or "http://127.0.0.1:8000/" -> { port, path }. */
export function parseTarget(text: string): { port: number; path: string } | null {
  const cleaned = text.trim().replace(/^https?:\/\//, "").replace(/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])?:?/, "");
  const match = /^(\d{1,5})(\/.*)?$/.exec(cleaned);
  if (!match) return null;
  const port = Number(match[1]);
  return port > 0 && port < 65536 ? { port, path: match[2] || "/" } : null;
}

function usePorts() {
  const runtime = LinuxRuntime.getInstance();
  const [ports, setPorts] = useState<GuestPort[]>(() => runtime.getPorts());
  useEffect(() => {
    const update = () => setPorts(runtime.getPorts());
    runtime.addEventListener("guest-event", update);
    return () => runtime.removeEventListener("guest-event", update);
  }, [runtime]);
  return ports;
}

/** A browser window for web servers running inside Linux (python -m http.server, Flask, Node…). */
export function PreviewApp({ initial, onTitle, onTerminal }: {
  initial: string;
  onTitle: (title: string) => void;
  onTerminal: (command: string) => void;
}) {
  const ports = usePorts();
  const [target, setTarget] = useState(() => parseTarget(initial));
  const [address, setAddress] = useState(() => (target ? `localhost:${target.port}${target.path}` : ""));
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(!!target);
  const frame = useRef<HTMLIFrameElement>(null);

  // Open the first server that appears while the window is empty.
  useEffect(() => {
    if (target || !ports.length) return;
    const first = ports.find((p) => p.port >= 1024) ?? ports[0];
    setTarget({ port: first.port, path: "/" });
    setAddress(`localhost:${first.port}/`);
    setLoading(true);
  }, [ports, target]);

  const go = (event?: FormEvent) => {
    event?.preventDefault();
    const next = parseTarget(address);
    if (!next) return;
    setTarget(next);
    setAddress(`localhost:${next.port}${next.path}`);
    setNonce((n) => n + 1);
    setLoading(true);
  };
  const loaded = () => {
    setLoading(false);
    try {
      const doc = frame.current?.contentWindow;
      const match = doc ? /^\/__guest\/(\d+)(\/.*)?$/.exec(doc.location.pathname) : null;
      if (match) setAddress(`localhost:${match[1]}${match[2] ?? "/"}${doc!.location.search}`);
      const title = frame.current?.contentDocument?.title;
      onTitle(title ? `${title} · Preview` : target ? `localhost:${target.port}` : "Preview");
    } catch { /* cross-origin navigation away from the preview */ }
  };
  const history = (step: -1 | 1) => { try { frame.current?.contentWindow?.history.go(step); } catch { /* ignore */ } };
  const live = target && ports.some((p) => p.port === target.port);

  return (
    <div className="rapp preview-app">
      <form className="rapp-toolbar" onSubmit={go}>
        <button type="button" onClick={() => history(-1)} title="Back" aria-label="Back"><ArrowLeft size={15} /></button>
        <button type="button" onClick={() => history(1)} title="Forward" aria-label="Forward"><ArrowRight size={15} /></button>
        <button type="button" onClick={() => { setNonce((n) => n + 1); setLoading(true); }} title="Reload" aria-label="Reload" disabled={!target}>
          <RotateCw size={14} className={loading ? "spinning" : ""} />
        </button>
        <label className="preview-address">
          <Globe size={13} />
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="localhost:8000/" spellCheck={false} aria-label="Address" />
          {target && <span className={`preview-dot ${live ? "on" : ""}`} title={live ? "Server is running" : "Nothing is listening on this port right now"} />}
        </label>
        <select value={target?.port ?? ""} onChange={(e) => { setAddress(`localhost:${e.target.value}/`); setTarget({ port: Number(e.target.value), path: "/" }); setNonce((n) => n + 1); setLoading(true); }} aria-label="Servers running in Linux">
          {!ports.length && <option value="">No servers</option>}
          {target && !ports.some((p) => p.port === target.port) && <option value={target.port}>:{target.port}</option>}
          {ports.map((p) => <option key={p.port} value={p.port}>:{p.port} {p.name}</option>)}
        </select>
        <button type="button" disabled={!target} onClick={() => target && window.open(previewUrl(target.port, target.path), "_blank", "noopener")} title="Open in a browser tab" aria-label="Open in a browser tab"><ExternalLink size={14} /></button>
      </form>
      {target ? (
        <iframe
          ref={frame}
          key={`${target.port}${target.path}#${nonce}`}
          className="preview-frame"
          src={previewUrl(target.port, target.path)}
          title={`Linux web server on port ${target.port}`}
          onLoad={loaded}
          allow="clipboard-read; clipboard-write; fullscreen"
        />
      ) : (
        <div className="rapp-empty">
          <Server size={34} strokeWidth={1.4} />
          <strong>No web server is running in Linux yet</strong>
          <p>Start one in a terminal and it opens here automatically. Servers bound to <code>localhost</code> work too.</p>
          <div className="rapp-examples">
            {[
              ["Static files", "python3 -m http.server 8000"],
              ["Node.js", "node -e \"require('http').createServer((q,s)=>s.end('Hello from Linux')).listen(3000)\""],
            ].map(([label, command]) => (
              <button key={label} onClick={() => onTerminal(command)}><TerminalSquare size={14} /> {label}<code>{command.length > 44 ? `${command.slice(0, 44)}…` : command}</code></button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

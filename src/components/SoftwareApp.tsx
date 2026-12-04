import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Check, Loader2, Package, Play, Search, Trash2, WifiOff, X } from "lucide-react";
import { LinuxRuntime, type ShellState } from "../LinuxRuntime";
import { CATALOG, CATEGORIES, CATEGORY_TINT, type Category, type CatalogEntry } from "../workspace/catalog";
import { notify } from "../workspace/notifications";

interface Job { id: number; action: "install" | "remove"; packages: string[]; label: string }
type Filter = "All" | Category | "Installed";

/** Installed state of every package in the list, from dpkg (no apt cache needed). */
async function installedSet(packages: string[]): Promise<Set<string>> {
  const result = await LinuxRuntime.getInstance().exec(["dpkg-query", "-W", "-f=${Package}\\t${db:Status-Status}\\n", ...packages], { timeout: 60 });
  return new Set(result.stdout.split("\n").filter((line) => line.endsWith("\tinstalled")).map((line) => line.split("\t")[0]));
}

/** A one-click front end to apt for the Debian archive, through the network relay. */
export function SoftwareApp({ onTerminal }: { onTerminal: (command: string) => void }) {
  const runtime = LinuxRuntime.getInstance();
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [installed, setInstalled] = useState<Set<string> | null>(null);
  const [extra, setExtra] = useState<{ name: string; description: string }[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [queue, setQueue] = useState<Job[]>([]);
  const [network, setNetwork] = useState(runtime.getNetwork());
  const nextJob = useRef(1);
  const queued = useRef(queue);
  queued.current = queue;

  const refresh = useCallback(async (more: string[] = []) => {
    try { setInstalled(await installedSet([...new Set([...CATALOG.flatMap((e) => e.packages), ...more])])); }
    catch { setInstalled(new Set()); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const update = () => setNetwork(runtime.getNetwork());
    runtime.addEventListener("network", update);
    return () => runtime.removeEventListener("network", update);
  }, [runtime]);
  useEffect(() => {
    if (job || !queue.length) return;
    setJob(queue[0]);
    setQueue((q) => q.slice(1));
  }, [job, queue]);

  const online = network.mode === "relay" && network.state === "online";
  const isInstalled = (entry: { packages: string[] }) => !!installed && entry.packages.every((p) => installed.has(p));
  const busy = (packages: string[]) => [job, ...queue].some((j) => j && j.packages.some((p) => packages.includes(p)));
  const enqueue = (action: Job["action"], packages: string[], label: string) =>
    setQueue((q) => [...q, { id: nextJob.current++, action, packages, label }]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATALOG.filter((entry) =>
      (filter === "All" || (filter === "Installed" ? isInstalled(entry) : entry.category === filter))
      && (!q || `${entry.name} ${entry.description} ${entry.packages.join(" ")}`.toLowerCase().includes(q)));
  }, [filter, query, installed]);

  const searchArchive = async () => {
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    try {
      const result = await runtime.exec(["apt-cache", "search", "--names-only", q], { timeout: 120 });
      const rows = result.stdout.split("\n").filter(Boolean).slice(0, 80).map((line) => {
        const [name, ...rest] = line.split(" - ");
        return { name: name.trim(), description: rest.join(" - ") };
      });
      setExtra(rows);
      void refresh(rows.map((r) => r.name));
    } catch (error) {
      notify("Package search failed", { tone: "error", body: error instanceof Error ? error.message : String(error) });
    } finally { setSearching(false); }
  };

  const finished = (finishedJob: Job) => {
    void refresh(extra?.map((r) => r.name) ?? []).then(() => undefined);
    installedSet(finishedJob.packages).then((now) => {
      const ok = finishedJob.action === "install" ? finishedJob.packages.every((p) => now.has(p)) : finishedJob.packages.every((p) => !now.has(p));
      notify(ok ? `${finishedJob.label} ${finishedJob.action === "install" ? "installed" : "removed"}` : `${finishedJob.label}: apt reported a problem`, {
        tone: ok ? "success" : "error",
        body: ok ? undefined : "See the output in the Software window.",
      });
    }).catch(() => undefined);
  };

  return (
    <div className="rapp software-app">
      <div className="rapp-toolbar software-head">
        <label className="software-search">
          <Search size={14} />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setExtra(null); }} onKeyDown={(e) => e.key === "Enter" && void searchArchive()} placeholder="Search apps and Debian packages" spellCheck={false} />
        </label>
        <button onClick={searchArchive} disabled={query.trim().length < 2 || searching} title="Search all ~57,000 Debian packages (apt-cache)">
          {searching ? <Loader2 size={14} className="spinning" /> : <Package size={14} />} Search Debian
        </button>
      </div>
      <div className="software-tabs" role="tablist">
        {(["All", ...CATEGORIES, "Installed"] as Filter[]).map((name) => (
          <button key={name} role="tab" aria-selected={filter === name} className={filter === name ? "on" : ""} onClick={() => setFilter(name)}>{name}</button>
        ))}
      </div>
      {!online && (
        <div className="software-banner"><WifiOff size={15} />
          <span>{network.mode === "off" ? "Linux is offline." : network.mode === "fetch" ? "Browser-fetch networking cannot reach Debian's servers." : "The network relay is not connected."} Installing needs the relay: Settings → System → Network.</span>
        </div>
      )}
      <div className="software-body">
        {extra && (
          <section>
            <h4>Debian archive · {extra.length ? `${extra.length} matches` : "no matches"}</h4>
            <div className="software-list">
              {extra.map((row) => {
                const have = installed?.has(row.name);
                return (
                  <div className="software-row" key={row.name}>
                    <div><strong>{row.name}</strong><small>{row.description}</small></div>
                    <Action installed={!!have} busy={busy([row.name])} disabled={!online && !have}
                      onInstall={() => enqueue("install", [row.name], row.name)} onRemove={() => enqueue("remove", [row.name], row.name)} />
                  </div>
                );
              })}
            </div>
          </section>
        )}
        <div className="software-grid">
          {shown.map((entry) => (
            <Card key={entry.id} entry={entry} installed={isInstalled(entry)} known={!!installed} busy={busy(entry.packages)} online={online}
              onInstall={() => enqueue("install", entry.packages, entry.name)}
              onRemove={() => enqueue("remove", entry.packages, entry.name)}
              onTry={() => entry.try && onTerminal(entry.try)} />
          ))}
          {!shown.length && !extra && <p className="app-empty">Nothing here. Press Enter to search the whole Debian archive.</p>}
        </div>
      </div>
      {job && <JobConsole key={job.id} job={job} pending={queue.length} onClose={() => setJob(null)} onDone={() => {
        finished(job);
        // Move on to the next queued package by itself; the last log stays open to read.
        setTimeout(() => setJob((current) => (current === job && queued.current.length ? null : current)), 1200);
      }} />}
    </div>
  );
}

function Card({ entry, installed, known, busy, online, onInstall, onRemove, onTry }: {
  entry: CatalogEntry; installed: boolean; known: boolean; busy: boolean; online: boolean;
  onInstall: () => void; onRemove: () => void; onTry: () => void;
}) {
  return (
    <article className="software-card" style={{ ["--cat" as string]: CATEGORY_TINT[entry.category] }}>
      <span className="software-monogram">{entry.name[0].toUpperCase()}</span>
      <div className="software-card-text">
        <strong>{entry.name}{entry.large && <em title="Downloads tens of megabytes and takes a few minutes in the emulator">large</em>}</strong>
        <small>{entry.description}</small>
        <code>{entry.packages.join(" ")}</code>
      </div>
      <div className="software-card-actions">
        {installed && entry.try && <button className="ghost" onClick={onTry} title={`Run: ${entry.try}`}><Play size={13} /> Try</button>}
        {known && <Action installed={installed} busy={busy} disabled={!online && !installed} onInstall={onInstall} onRemove={onRemove} />}
      </div>
    </article>
  );
}

function Action({ installed, busy, disabled, onInstall, onRemove }: { installed: boolean; busy: boolean; disabled: boolean; onInstall: () => void; onRemove: () => void }) {
  if (busy) return <button disabled><Loader2 size={13} className="spinning" /> Working…</button>;
  if (installed) return (
    <span className="software-installed">
      <span><Check size={13} /> Installed</span>
      <button className="ghost danger" onClick={onRemove} title="Remove"><Trash2 size={13} /></button>
    </span>
  );
  return <button className="primary" onClick={onInstall} disabled={disabled}>Install</button>;
}

/** Runs apt in a real PTY and shows its output, so progress and prompts are visible. */
function JobConsole({ job, pending, onDone, onClose }: { job: Job; pending: number; onDone: () => void; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ShellState>("starting");
  const reported = useRef(false);
  useEffect(() => {
    const terminal = new Terminal({
      convertEol: false, fontSize: 11.5, lineHeight: 1.15, cursorBlink: false, disableStdin: true, scrollback: 3000, allowTransparency: true,
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', Menlo, monospace",
      theme: { background: "#00000000", foreground: "#c8d3f5" },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host.current!);
    try { fit.fit(); } catch { /* hidden */ }
    const runtime = LinuxRuntime.getInstance();
    const id = `software-${job.id}`;
    const list = job.packages.map((p) => p.replace(/[^a-z0-9.+-]/g, "")).join(" ");
    const script = job.action === "install"
      ? `echo "\\$ sudo apt-get install ${list}"; sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y ${list}`
      : `echo "\\$ sudo apt-get remove ${list}"; sudo env DEBIAN_FRONTEND=noninteractive apt-get remove -y ${list}`;
    void runtime.spawnTerminal(id, terminal, (s) => setState(s), "/home/user", { command: ["bash", "-c", `${script}; status=$?; echo; [ $status = 0 ] && echo "Done." || echo "apt exited with status $status."; exit $status`] });
    const observer = new ResizeObserver(() => { try { fit.fit(); runtime.resizeTerminal(id, terminal.cols, terminal.rows); } catch { /* hidden */ } });
    observer.observe(host.current!);
    return () => { observer.disconnect(); runtime.closeTerminal(id); terminal.dispose(); };
  }, [job]);
  useEffect(() => {
    if ((state === "exited" || state === "failed") && !reported.current) { reported.current = true; onDone(); }
  }, [state]);
  const done = state === "exited" || state === "failed";
  return (
    <div className="software-job">
      <div className="software-job-head">
        {done ? <Check size={14} /> : <Loader2 size={14} className="spinning" />}
        <strong>{done ? "Finished" : job.action === "install" ? "Installing" : "Removing"} {job.label}</strong>
        {pending > 0 && <small>{pending} more queued</small>}
        <button onClick={onClose} disabled={!done} title={done ? "Close" : "Wait for apt to finish"} aria-label="Close"><X size={14} /></button>
      </div>
      <div className="software-job-term" ref={host} />
    </div>
  );
}

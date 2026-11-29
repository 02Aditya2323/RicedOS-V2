import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Cpu, HardDrive, RefreshCw, Search, Timer, Clock3, MemoryStick } from "lucide-react";
import { LinuxRuntime, type GuestProcess, type SystemInfo } from "../LinuxRuntime";
import { useActivity, sparkPath } from "../workspace/activity";

const memory = (value: number) =>
  value >= 1048576 ? `${(value / 1048576).toFixed(1)} MiB` : `${Math.round(value / 1024)} KiB`;
const uptime = (since: number) => {
  if (!since) return "—";
  const s = Math.floor((Date.now() - since) / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
};
const STATES: Record<string, string> = { R: "Running", S: "Sleeping", D: "Disk wait", Z: "Zombie", T: "Stopped", I: "Idle" };

function Graph({ values, label, icon: Icon, value, tone }: { values: number[]; label: string; icon: typeof Cpu; value: string; tone: string }) {
  return (
    <div className="monitor-graph" style={{ ["--tone" as string]: tone }}>
      <div className="monitor-graph-head">
        <Icon size={15} />
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <svg viewBox="0 0 240 56" preserveAspectRatio="none" aria-hidden>
        {[14, 28, 42].map((y) => (
          <line key={y} x1="0" x2="240" y1={y} y2={y} className="grid" />
        ))}
        <path d={sparkPath(values, 240, 56, true)} className="area" />
        <path d={sparkPath(values, 240, 56)} className="line" />
      </svg>
    </div>
  );
}

export function SystemMonitor({ hidden }: { hidden: boolean }) {
  const runtime = LinuxRuntime.getInstance();
  const activity = useActivity();
  const [processes, setProcesses] = useState<GuestProcess[]>([]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"pid" | "rssBytes" | "cpuSeconds">("pid");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<GuestProcess | null>(null);
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [showKernel, setShowKernel] = useState(false);
  const processAction = async (action: "terminate" | "kill" | "pause" | "resume") => {
    if (!selected || !confirm(`${action} process ${selected.pid}?\n${selected.command}`)) return;
    try { await runtime.signalProcess(selected, action); await refresh(); setSelected(null); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const pending = useRef(false);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    try {
      const [list, system] = await Promise.all([runtime.processes(), runtime.systemInfo()]);
      setProcesses(list);
      setInfo(system);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }, [runtime]);
  useEffect(() => {
    if (hidden) return;
    void refresh();
    // Each refresh asks the guest agent to walk /proc; poll gently.
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [hidden, refresh]);
  const hasCpu = processes.some((p) => p.cpuSeconds > 0);
  const hasRss = processes.some((p) => p.rssBytes > 0);
  const visible = useMemo(
    () =>
      processes
        .filter((item) => (showKernel || !item.kernel) && `${item.pid} ${item.user ?? ""} ${item.command}`.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) => (sort === "pid" ? a.pid - b.pid : b[sort] - a[sort])),
    [processes, query, sort, showKernel],
  );
  const cpu = activity.samples.map((s) => s.cpu);
  const disk = activity.samples.map((s) => s.disk);
  const avg = Math.round(cpu.reduce((a, b) => a + b, 0) / Math.max(1, cpu.length));

  return (
    <div className="monitor-app">
      <div className="monitor-toolbar">
        <Activity size={17} />
        <strong>System Monitor</strong>
        <span>{info ? `${info.kernel} · v86` : "Linux guest · v86"}</span>
        <button onClick={() => void refresh()} disabled={loading} title="Refresh processes" className={loading ? "spinning" : ""}>
          <RefreshCw size={15} />
        </button>
      </div>
      <div className="monitor-graphs">
        <Graph values={cpu} label="Guest CPU busy" icon={Cpu} value={`${activity.cpu}%`} tone="#7aa2f7" />
        <Graph values={disk} label="Root filesystem I/O" icon={HardDrive} value={`${activity.disk}%`} tone="#e0af68" />
      </div>
      <div className="monitor-metrics">
        <div><Timer size={15} /><span>60s average CPU</span><strong>{avg}%</strong></div>
        <div><MemoryStick size={15} /><span>Memory used</span><strong title={info ? `${memory(info.memTotal - info.memAvailable)} of ${memory(info.memTotal)}` : undefined}>{info ? `${Math.round((info.memTotal - info.memAvailable) / 1048576)} / ${Math.round(info.memTotal / 1048576)} MiB` : "—"}</strong></div>
        <div><HardDrive size={15} /><span>Last file fetch</span><strong>{activity.latencyMs === null ? "—" : `${activity.latencyMs.toFixed(0)} ms`}</strong></div>
        <div><Activity size={15} /><span>Running processes</span><strong>{processes.length}</strong></div>
        <div><Clock3 size={15} /><span>Uptime</span><strong>{uptime(runtime.bootedAt)}</strong></div>
      </div>
      <div className="monitor-filter">
        <Search size={15} />
        <input aria-label="Filter processes" placeholder="Filter by PID or command…" value={query} onChange={(event) => setQuery(event.target.value)} />
        <label className="monitor-kernel-toggle"><input type="checkbox" checked={showKernel} onChange={(e) => setShowKernel(e.target.checked)} /> Kernel threads</label>
        {hasRss && <span>Listed RSS: {memory(visible.reduce((sum, item) => sum + item.rssBytes, 0))}</span>}
      </div>
      <div className="monitor-process-actions"><span>{selected ? `PID ${selected.pid} selected` : "Select a process for actions"}</span><button disabled={!selected} onClick={() => void processAction(selected?.state === "T" ? "resume" : "pause")}>{selected?.state === "T" ? "Resume" : "Pause"}</button><button disabled={!selected} onClick={() => void processAction("terminate")}>End process</button><button disabled={!selected} onClick={() => void processAction("kill")}>Force kill</button></div>
      {error && <div className="app-error" role="alert">{error}</div>}
      <div className="monitor-list">
        <table>
          <thead>
            <tr>
              <th><button onClick={() => setSort("pid")}>PID{sort === "pid" ? " ↑" : ""}</button></th>
              <th>State</th>
              <th>User</th>
              <th>Command</th>
              {hasCpu && <th><button onClick={() => setSort("cpuSeconds")}>CPU time{sort === "cpuSeconds" ? " ↓" : ""}</button></th>}
              {hasRss && <th><button onClick={() => setSort("rssBytes")}>RSS{sort === "rssBytes" ? " ↓" : ""}</button></th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.pid} className={selected?.pid === item.pid ? "selected" : ""} onClick={() => setSelected(item)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") setSelected(item); }}>
                <td>{item.pid}</td>
                <td><span className={`proc-state state-${item.state}`}>{STATES[item.state] ?? item.state}</span></td>
                <td>{item.user ?? ""}</td>
                <td title={item.command}>{item.command}</td>
                {hasCpu && <td>{item.cpuSeconds.toFixed(1)} s</td>}
                {hasRss && <td>{memory(item.rssBytes)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="monitor-foot">
        CPU is the emulated processor's instruction rate relative to its peak; I/O is time spent serving the 9p root. Processes come from the guest kernel's /proc every 4 seconds while visible.
      </div>
    </div>
  );
}

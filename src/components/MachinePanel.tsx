import { useEffect, useRef, useState } from "react";
import { Cpu, MemoryStick, HardDrive, Timer, TerminalSquare, Network, Download } from "lucide-react";
import { LinuxRuntime, MEMORY_KEY, memorySetting, type SystemInfo } from "../LinuxRuntime";

const mib = (bytes: number) => `${Math.round(bytes / 1048576)} MiB`;
const seconds = (ms?: number) => (ms === undefined ? "—" : `${(ms / 1000).toFixed(1)} s`);

/** Live facts about the emulated PC and the Linux running on it. */
export function MachinePanel({ terminals }: { terminals: number }) {
  const runtime = LinuxRuntime.getInstance();
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [error, setError] = useState("");
  const [memory, setMemory] = useState(memorySetting);
  const [console, setConsole] = useState(false);
  const diagnostics = runtime.getDiagnostics();
  useEffect(() => {
    let live = true;
    const load = () => runtime.systemInfo().then((value) => { if (live) { setInfo(value); setError(""); } }).catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    void load();
    const timer = setInterval(load, 5000);
    return () => { live = false; clearInterval(timer); };
  }, [runtime]);
  const used = info ? info.memTotal - info.memAvailable : 0;
  const rows: [string, string][] = [
    ["Hardware", "v86 0.5.476 · x86 → WebAssembly JIT"],
    ["Processor", info?.cpuModel ?? "x86 (32-bit)"],
    ["Kernel", info ? `${info.kernel} (${info.machine})` : "Linux"],
    ["Distribution", info?.distro ?? "Debian GNU/Linux (i386)"],
    ["Root", "virtio-9p · shared with the desktop"],
    ["Terminals", `${terminals} open · real PTYs`],
  ];
  return (
    <section className="machine-panel" aria-label="Emulated machine">
      <div className="storage-panel-heading"><h4>Machine</h4><span>{runtime.isReady() ? "Linux running" : runtime.getStatus()}</span></div>
      <div className="machine-gauges">
        <div><MemoryStick size={15} /><span>Memory</span><strong>{info ? `${Math.round(used / 1048576)} / ${mib(info.memTotal)}` : "—"}</strong>
          <i style={{ width: info ? `${Math.round((used / info.memTotal) * 100)}%` : "0%" }} /></div>
        <div><HardDrive size={15} /><span>Changed files</span><strong>{mib(diagnostics.dirtyBytes)}</strong></div>
        <div><Timer size={15} /><span>Boot to desktop</span><strong>{seconds(diagnostics.timings.timeToAgentMs)}</strong></div>
        <div><Download size={15} /><span>Boot download</span><strong>{mib(diagnostics.bootAssetBytes)}</strong></div>
        <div><Cpu size={15} /><span>Load (1m)</span><strong>{info ? info.load[0].toFixed(2) : "—"}</strong></div>
        <div><Network size={15} /><span>Network</span><strong>{runtime.getNetwork().enabled ? runtime.getNetwork().mode : "off"}</strong></div>
      </div>
      <div className="specs-table">
        {rows.map(([key, value]) => (
          <div className="spec-row" key={key}><span className="spec-key">{key}</span><span className="spec-val">{value}</span></div>
        ))}
      </div>
      {error && <p className="app-error">{error}</p>}
      <div className="settings-row machine-memory">
        <label className="settings-label">Guest RAM (applies after reload)</label>
        <div className="font-size-options">
          {[256, 512, 768, 1024].map((size) => (
            <button key={size} className={`pill-btn ${memory === size ? "active" : ""}`} onClick={() => {
              localStorage.setItem(MEMORY_KEY, String(size));
              setMemory(size);
            }}>{size} MiB</button>
          ))}
          {diagnostics.memoryMB > 0 && memory !== diagnostics.memoryMB && <button className="pill-btn" onClick={() => location.reload()}>Reload now</button>}
        </div>
      </div>
      <div className="storage-actions">
        <button onClick={() => setConsole((open) => !open)}><TerminalSquare size={14} /> {console ? "Hide" : "Open"} rescue console</button>
      </div>
      {console && <RescueConsole />}
    </section>
  );
}

/** The serial line (ttyS0): kernel messages and a root shell that works even if the agent does not. */
function RescueConsole() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    void Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]).then(([{ Terminal }, { FitAddon }]) => {
      if (disposed || !host.current) return;
      const runtime = LinuxRuntime.getInstance();
      const terminal = new Terminal({ fontSize: 12, fontFamily: "'JetBrains Mono Variable', Menlo, monospace", convertEol: true, theme: { background: "#0b0f19" }, rows: 14 });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(host.current);
      fit.fit();
      terminal.write(runtime.getBootLog().slice(-200).join("\r\n") + "\r\n");
      const decoder = new TextDecoder();
      const off = runtime.onSerial((bytes) => terminal.write(decoder.decode(bytes, { stream: true })));
      const input = terminal.onData((data) => runtime.sendSerial(data));
      runtime.sendSerial("\r");
      cleanup = () => { off(); input.dispose(); terminal.dispose(); };
    });
    return () => { disposed = true; cleanup(); };
  }, []);
  return <div className="rescue-console" ref={host} />;
}

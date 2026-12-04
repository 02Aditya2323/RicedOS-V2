import { useEffect, useRef, useState } from "react";
import { TerminalSquare } from "lucide-react";
import { LinuxRuntime, MEMORY_KEY, memorySetting, type SystemInfo } from "../../LinuxRuntime";
import { RicedLogo } from "../AppIcon";
import { Button, Group, Message, Page, Row, Segmented, Toggle } from "./ui";

const mib = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;
const seconds = (ms?: number) => (ms === undefined ? "—" : `${(ms / 1000).toFixed(1)} s`);
const uptime = (s: number) => s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;

export function AboutPage({ terminals }: { terminals: number }) {
  const runtime = LinuxRuntime.getInstance();
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [error, setError] = useState("");
  const [memory, setMemory] = useState(memorySetting);
  const [rescue, setRescue] = useState(false);
  const diagnostics = runtime.getDiagnostics();
  useEffect(() => {
    let live = true;
    const load = () => runtime.systemInfo().then((value) => { if (live) { setInfo(value); setError(""); } }, (e) => live && setError(e instanceof Error ? e.message : String(e)));
    void load();
    const timer = setInterval(load, 5000);
    return () => { live = false; clearInterval(timer); };
  }, [runtime]);
  const used = info ? info.memTotal - info.memAvailable : 0;
  const disk = info ? info.diskTotal - info.diskFree : 0;
  return (
    <Page title="About">
      <div className="st-about-hero">
        <span className="st-about-logo"><RicedLogo size={42} /></span>
        <div>
          <h3>RicedOS</h3>
          <p>{info ? `${info.distro} · ${info.kernel}` : "Debian GNU/Linux 10 · Linux 6.8"}</p>
          <small>A real Linux kernel on an emulated x86 PC, running in this browser tab.</small>
        </div>
      </div>
      <Message text={error} tone="error" />

      <Group title="Right now">
        <Row label="Memory" detail={info ? `${mib(used)} of ${mib(info.memTotal)} in use` : "—"}>
          <span className="st-meter"><i style={{ width: info ? `${Math.round((used / info.memTotal) * 100)}%` : "0%" }} /></span>
        </Row>
        <Row label="Root disk" detail="Debian over 9p; grows as you add files">
          <span className="st-value">{info ? `${mib(disk)} used` : "—"}</span>
        </Row>
        <Row label="Load average" detail="1, 5 and 15 minutes"><span className="st-value">{info ? info.load.map((l) => l.toFixed(2)).join("  ") : "—"}</span></Row>
        <Row label="Uptime"><span className="st-value">{info ? uptime(info.uptime) : "—"}</span></Row>
        <Row label="Terminals open"><span className="st-value">{terminals}</span></Row>
      </Group>

      <Group title="Machine">
        <Row label="Emulator" detail="v86 0.5.476 · x86 → WebAssembly JIT, in its own worker thread" />
        <Row label="Processor" detail={info?.cpuModel ?? "x86 (32-bit)"} />
        <Row label="Kernel" detail={info ? `${info.kernel} (${info.machine})` : "Linux 6.8.12"} />
        <Row label="Root filesystem" detail="Debian over virtio-9p, shared live with the desktop" />
        <Row label="Boot to desktop" detail={`${seconds(diagnostics.timings.timeToAgentMs)} · ${mib(diagnostics.bootAssetBytes)} of boot files`} />
      </Group>

      <Group title="Memory" footer="More memory helps compilers and apt; less leaves more for the rest of your computer. Applies after a reload.">
        <Row label="Guest RAM">
          <Segmented label="Guest RAM" value={memory} onChange={(size) => { localStorage.setItem(MEMORY_KEY, String(size)); setMemory(size); }}
            options={[256, 512, 768, 1024].map((v) => ({ value: v, label: v === 1024 ? "1 GB" : `${v} MB` }))} />
        </Row>
        {diagnostics.memoryMB > 0 && memory !== diagnostics.memoryMB && (
          <Row label={`Running with ${diagnostics.memoryMB} MB`} detail="Reload to use the new size"><Button kind="primary" onClick={() => location.reload()}>Reload now</Button></Row>
        )}
      </Group>

      <Group title="Advanced" footer="The serial line shows kernel messages and has a root shell that works even if the desktop agent does not.">
        <Row label="Rescue console" icon={TerminalSquare} tint="#64748b"><Toggle label="Rescue console" checked={rescue} onChange={setRescue} /></Row>
        {rescue && <div className="st-rescue"><RescueConsole /></div>}
      </Group>
    </Page>
  );
}

/** The serial line (ttyS0): kernel messages and a root shell. */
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

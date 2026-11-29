import { useEffect, useState } from "react";
import { Wifi, WifiOff } from "lucide-react";
import { LinuxRuntime } from "../LinuxRuntime";
import { readNetworkSettings, saveNetworkSettings, type NetworkSettings } from "../workspace/network";

const MODES: { id: NetworkSettings["mode"]; label: string; detail: string }[] = [
  { id: "off", label: "Offline", detail: "No network card. Fastest and fully private." },
  { id: "fetch", label: "Browser fetch", detail: "HTTP through the browser's fetch(). No server needed; sites must allow CORS, or set a CORS proxy." },
  { id: "wisp", label: "Wisp relay", detail: "Full TCP (HTTPS, git, apt, pip) through a Wisp WebSocket relay you run or trust." },
];

export function NetworkPanel() {
  const runtime = LinuxRuntime.getInstance();
  const [settings, setSettings] = useState(readNetworkSettings);
  const [network, setNetwork] = useState(runtime.getNetwork());
  const [message, setMessage] = useState("");
  const [restartNeeded, setRestartNeeded] = useState(false);
  useEffect(() => {
    const update = () => setNetwork(runtime.getNetwork());
    runtime.addEventListener("network", update);
    update();
    return () => runtime.removeEventListener("network", update);
  }, [runtime]);
  const save = () => {
    try {
      saveNetworkSettings(settings);
      setRestartNeeded(true);
      setMessage("Network preference saved. Reload RicedOS to apply it.");
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };
  return <section className="network-panel" aria-label="Linux networking">
    <div className="storage-panel-heading"><h4>Linux networking</h4><span>{network.enabled ? <><Wifi size={14} /> {network.mode} · {network.address}</> : <><WifiOff size={14} /> Offline this session</>}</span></div>
    <p>The emulated PC has a virtio network card. v86's built-in router gives the guest 192.168.86.100 with DNS and a gateway; traffic leaves through the browser. Nothing runs on a RicedOS server.</p>
    <div className="network-modes" role="radiogroup" aria-label="Network mode">
      {MODES.map((mode) => (
        <label key={mode.id} className={`network-mode ${settings.mode === mode.id ? "active" : ""}`}>
          <input type="radio" name="network-mode" checked={settings.mode === mode.id} onChange={() => setSettings((s) => ({ ...s, mode: mode.id }))} />
          <strong>{mode.label}</strong><small>{mode.detail}</small>
        </label>
      ))}
    </div>
    {settings.mode === "wisp" && <label className="network-control">Wisp relay URL
      <input value={settings.relayUrl} onChange={(event) => setSettings((s) => ({ ...s, relayUrl: event.target.value }))} placeholder="wss://relay.example.com/" spellCheck={false} />
    </label>}
    {settings.mode === "fetch" && <label className="network-control">CORS proxy (optional)
      <input value={settings.corsProxy} onChange={(event) => setSettings((s) => ({ ...s, corsProxy: event.target.value }))} placeholder="https://proxy.example.com/?url=" spellCheck={false} />
    </label>}
    <div className="storage-actions"><button onClick={save}>Save network preference</button>{restartNeeded && <button onClick={() => window.location.reload()}>Reload now</button>}</div>
    {network.error && <p className="app-error">{network.error}</p>}
    {message && <p className="storage-message" role="status">{message}</p>}
  </section>;
}

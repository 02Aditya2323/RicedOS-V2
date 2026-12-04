import { useEffect, useState } from "react";
import { Check, Wifi, WifiOff } from "lucide-react";
import { LinuxRuntime } from "../../LinuxRuntime";
import { readNetworkSettings, saveNetworkSettings, type NetworkSettings } from "../../workspace/network";
import { Button, Group, Message, Page, Row } from "./ui";

const MODES: { id: NetworkSettings["mode"]; label: string; detail: string }[] = [
  { id: "auto", label: "Automatic", detail: "Through the relay of the server that serves RicedOS, when it has one. When you run RicedOS yourself, that is your own computer." },
  { id: "relay", label: "Custom relay", detail: "A Wisp relay you run or trust elsewhere, by address." },
  { id: "fetch", label: "Browser only", detail: "Plain HTTP through the browser's fetch(), to sites that allow it. Needs no server; apt and git do not work." },
  { id: "off", label: "Offline", detail: "Nothing leaves the browser. Web previews of servers inside Linux still work." },
];
const size = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

export function NetworkPage() {
  const runtime = LinuxRuntime.getInstance();
  const [settings, setSettings] = useState(readNetworkSettings);
  const [saved, setSaved] = useState(readNetworkSettings);
  const [network, setNetwork] = useState(runtime.getNetwork());
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" | "success" }>({ text: "", tone: "info" });
  const [probe, setProbe] = useState<{ busy: boolean; text: string; ok?: boolean }>({ busy: false, text: "" });
  useEffect(() => {
    const update = () => setNetwork(runtime.getNetwork());
    runtime.addEventListener("network", update);
    update();
    return () => runtime.removeEventListener("network", update);
  }, [runtime]);
  const changed = JSON.stringify(settings) !== JSON.stringify(saved);
  const save = () => {
    try {
      saveNetworkSettings(settings);
      setSaved(readNetworkSettings());
      setMessage({ text: "Saved. Reload RicedOS to reconnect Linux with this setting.", tone: "success" });
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : String(error), tone: "error" }); }
  };
  const test = async () => {
    setProbe({ busy: true, text: "Fetching archive.debian.org from Linux…" });
    try {
      const result = await runtime.exec(["curl", "-sS", "-o", "/dev/null", "-m", "20", "-w", "%{http_code} %{time_total}", "http://archive.debian.org/debian/"], { timeout: 30 });
      const [code, seconds] = result.stdout.trim().split(" ");
      setProbe(result.status === 0 && code === "200"
        ? { busy: false, ok: true, text: `Linux reached the internet: HTTP 200 in ${Number(seconds).toFixed(2)} s.` }
        : { busy: false, ok: false, text: result.stderr.trim() || `curl exited with ${result.status}` });
    } catch (error) { setProbe({ busy: false, ok: false, text: error instanceof Error ? error.message : String(error) }); }
  };
  const online = network.mode !== "off" && network.state === "online";
  const status = network.mode === "relay"
    ? network.state === "online" ? "Connected" : network.state === "connecting" ? "Connecting…" : "Relay unreachable"
    : network.mode === "fetch" ? "Browser only (HTTP)" : "Offline";

  return (
    <Page title="Network" subtitle="Linux has a virtual network card. A small router in your browser handles its traffic and hands each connection to the route you choose here.">
      <div className={`st-net-hero ${online ? "on" : network.state === "connecting" ? "wait" : "off"}`}>
        <span className="st-net-orb">{online ? <Wifi size={20} /> : <WifiOff size={20} />}</span>
        <div>
          <strong>{status}</strong>
          <small>{network.address ? `Linux address ${network.address}` : "No address"}{network.relay ? ` · ${network.relay}` : ""}</small>
        </div>
        <Button onClick={test} disabled={probe.busy || !runtime.isReady() || network.mode === "off"}>{probe.busy ? "Testing…" : "Test connection"}</Button>
      </div>
      <Message text={probe.text} tone={probe.ok === false ? "error" : probe.ok ? "success" : "info"} />
      <Message text={network.error} tone="error" />

      <Group title="Activity">
        <Row label="Received" detail="Since Linux started"><span className="st-value">{size(network.bytesIn)}</span></Row>
        <Row label="Sent"><span className="st-value">{size(network.bytesOut)}</span></Row>
        <Row label="Open connections"><span className="st-value">{network.connections}</span></Row>
      </Group>

      <Group title="Route" footer="Browsers cannot open raw network connections, so full internet for Linux needs a relay outside the browser. Everything else in RicedOS runs in this tab.">
        {MODES.map((mode) => (
          <button key={mode.id} className={`st-choice ${settings.mode === mode.id ? "on" : ""}`} onClick={() => setSettings((s) => ({ ...s, mode: mode.id }))} role="radio" aria-checked={settings.mode === mode.id}>
            <span className="st-choice-text"><strong>{mode.label}</strong><small>{mode.detail}</small></span>
            <span className="st-choice-check">{settings.mode === mode.id && <Check size={14} strokeWidth={3} />}</span>
          </button>
        ))}
        {settings.mode === "relay" && (
          <Row label="Relay address" stacked>
            <input className="st-input" value={settings.relayUrl} onChange={(e) => setSettings((s) => ({ ...s, relayUrl: e.target.value }))} placeholder="wss://relay.example.com/wisp/" spellCheck={false} />
          </Row>
        )}
        {settings.mode === "fetch" && (
          <Row label="CORS proxy (optional)" stacked>
            <input className="st-input" value={settings.corsProxy} onChange={(e) => setSettings((s) => ({ ...s, corsProxy: e.target.value }))} placeholder="https://proxy.example.com/?url=" spellCheck={false} />
          </Row>
        )}
      </Group>
      <div className="st-actions">
        <Message text={message.text} tone={message.tone} />
        {message.tone === "success" && !changed && <Button onClick={() => location.reload()}>Reload now</Button>}
        <Button kind="primary" onClick={save} disabled={!changed}>Save</Button>
      </div>
    </Page>
  );
}

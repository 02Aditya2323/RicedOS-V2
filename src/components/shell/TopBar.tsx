import { useEffect, useState } from "react";
import {
  Bell,
  Columns3,
  Gauge,
  Keyboard,
  LockKeyhole,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { AppIcon, RicedLogo } from "../AppIcon";
import { BatGlyph, PumpkinMark } from "./HauntedLayer";
import "../../styles/bar.css";
import { useActivity, sparkPath } from "../../workspace/activity";
import { useNotices, markAllRead } from "../../workspace/notifications";
import { useGraphics, type GraphicsPreference } from "../../workspace/graphics";
import { NotificationCenter } from "./Notifications";
import { APPS } from "../../workspace/apps";
import type { WindowItem } from "../../workspace/useDesktop";
import { LinuxRuntime } from "../../LinuxRuntime";

const GRAPHICS: GraphicsPreference[] = ["auto", "quality", "balanced", "performance"];
const titleCase = (s: string) => s[0].toUpperCase() + s.slice(1);

/** One floating bar: launcher + workspaces · clock · system status + control center. */
export function TopBar({
  haunted = false,
  status,
  workspace,
  windows,
  activeWin,
  tiled,
  isMuted,
  volume,
  launcherHint,
  onLauncher,
  onWorkspace,
  onToggleTiling,
  onToggleMute,
  onShortcuts,
  onSettings,
  onNetwork,
  onLock,
  onMonitor,
  username,
}: {
  haunted?: boolean;
  status: string;
  workspace: number;
  windows: WindowItem[];
  activeWin?: WindowItem;
  tiled: boolean;
  isMuted: boolean;
  volume: number;
  launcherHint: string;
  onLauncher: () => void;
  onWorkspace: (n: number) => void;
  onToggleTiling: () => void;
  onToggleMute: () => void;
  onShortcuts: () => void;
  onSettings: () => void;
  onNetwork: () => void;
  onLock: () => void;
  onMonitor: () => void;
  username: string;
}) {
  const [panel, setPanel] = useState<"none" | "notices" | "control">("none");
  const notices = useNotices();
  const unread = notices.filter((n) => !n.read).length;
  useEffect(() => {
    if (panel === "none") return;
    const close = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(".notification-center, .control-center, .bar-clock, .bar-bell, .bar-control"))
        setPanel("none");
    };
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setPanel("none");
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [panel]);
  const toggle = (next: "notices" | "control") => {
    setPanel((open) => {
      if (open !== next && next === "notices") markAllRead();
      return open === next ? "none" : next;
    });
  };
  const running = status === "Linux running";
  const failed = status.startsWith("Linux failed");
  const network = useNetwork();
  const online = network.mode !== "off" && network.state === "online";

  return (
    <header className="topbar">
      <div className="bar">
        <div className="bar-side">
          <button className="bar-logo" onClick={onLauncher} title={`Search apps, files and commands (${launcherHint})`}>
            {haunted ? <PumpkinMark size={20} /> : <RicedLogo size={19} />}
            <span>RicedOS</span>
          </button>
          <nav className="bar-ws" aria-label="Workspaces">
            {[1, 2, 3, 4].map((n) => {
              const count = windows.filter((w) => w.workspace === n).length;
              return (
                <button
                  key={n}
                  className={`${workspace === n ? "current" : ""} ${count ? "occupied" : ""}`}
                  onClick={() => onWorkspace(n)}
                  aria-label={`Workspace ${n}${count ? `, ${count} windows` : ""}`}
                  aria-current={workspace === n ? "page" : undefined}
                  title={`Workspace ${n}${count ? ` · ${count} window${count > 1 ? "s" : ""}` : ""}`}
                >
                  <i />
                </button>
              );
            })}
          </nav>
          <div className="bar-window" title={activeWin?.path}>
            {activeWin ? <><AppIcon name={APPS[activeWin.kind].art} size={16} /><span>{activeWin.title}</span></> : <span className="dim">Desktop</span>}
          </div>
        </div>

        <button className="bar-clock" onClick={() => toggle("notices")} aria-expanded={panel === "notices"} title="Calendar and notifications">
          {haunted && <span className="bar-bat" title="Happy Kiroween"><BatGlyph size={18} /></span>}
          <Clock />
        </button>

        <div className="bar-side bar-right">
          {!running ? (
            <span className={`bar-status ${failed ? "failed" : ""}`} title={status}>
              <i />{failed ? "Linux failed" : status.replace("...", "…")}
            </span>
          ) : <Meter onClick={onMonitor} />}
          <div className="bar-tray">
            <button className={`bar-icon bar-net ${online ? "online" : network.state === "connecting" ? "connecting" : "offline"}`} onClick={onNetwork} title={online ? `Online · ${network.address}` : network.mode === "off" ? "Linux is offline" : `Network: ${network.state}`} aria-label="Network settings">
              {online ? <Wifi size={15} /> : <WifiOff size={15} />}
              <span className="bar-net-dot" aria-hidden />
            </button>
            <button className="bar-icon bar-bell" onClick={() => toggle("notices")} title="Notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
              <Bell size={15} />
              {unread > 0 && <span className="bar-badge" />}
            </button>
            <button className={`bar-icon bar-control ${panel === "control" ? "open" : ""}`} onClick={() => toggle("control")} title="Control center" aria-label="Control center" aria-expanded={panel === "control"}>
              <SlidersHorizontal size={15} />
            </button>
          </div>
          <button className="bar-avatar" onClick={() => toggle("control")} title={username} aria-label={`${username}: control center`}>
            {username.slice(0, 1).toUpperCase() || "U"}
          </button>
        </div>
      </div>
      {panel === "notices" && <NotificationCenter onClose={() => setPanel("none")} />}
      {panel === "control" && (
        <ControlCenter
          username={username}
          running={running}
          tiled={tiled}
          isMuted={isMuted}
          volume={volume}
          online={online}
          address={network.address}
          close={() => setPanel("none")}
          onToggleTiling={onToggleTiling}
          onToggleMute={onToggleMute}
          onShortcuts={onShortcuts}
          onSettings={onSettings}
          onNetwork={onNetwork}
          onLock={onLock}
        />
      )}
    </header>
  );
}

function useNetwork() {
  const runtime = LinuxRuntime.getInstance();
  const [network, setNetwork] = useState(runtime.getNetwork());
  useEffect(() => {
    const update = () => setNetwork(runtime.getNetwork());
    runtime.addEventListener("network", update);
    return () => runtime.removeEventListener("network", update);
  }, [runtime]);
  return network;
}

function ControlCenter(props: {
  username: string; running: boolean; tiled: boolean; isMuted: boolean; volume: number; online: boolean; address: string;
  close: () => void; onToggleTiling: () => void; onToggleMute: () => void; onShortcuts: () => void;
  onSettings: () => void; onNetwork: () => void; onLock: () => void;
}) {
  const graphics = useGraphics();
  const nextGraphics = GRAPHICS[(GRAPHICS.indexOf(graphics.preference) + 1) % GRAPHICS.length];
  const run = (fn: () => void) => () => { props.close(); fn(); };
  return (
    <div className="control-center" role="dialog" aria-label="Control center" onPointerDown={(e) => e.stopPropagation()}>
      <div className="cc-user">
        <span className="bar-avatar large">{props.username.slice(0, 1).toUpperCase() || "U"}</span>
        <div><strong>{props.username}</strong><small>{props.running ? "Linux running" : "Linux starting…"}</small></div>
        <button onClick={run(props.onLock)} title="Lock screen" aria-label="Lock screen"><LockKeyhole size={15} /></button>
      </div>
      <div className="cc-tiles">
        <button className={`cc-tile ${props.tiled ? "on" : ""}`} onClick={props.onToggleTiling}>
          <Columns3 size={17} /><span><strong>Tiling</strong><small>{props.tiled ? "On" : "Floating"}</small></span>
        </button>
        <button className={`cc-tile ${!props.isMuted ? "on" : ""}`} onClick={props.onToggleMute}>
          {props.isMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}<span><strong>Sound</strong><small>{props.isMuted ? "Muted" : `${Math.round(props.volume * 100)}%`}</small></span>
        </button>
        <button className={`cc-tile ${props.online ? "on" : ""}`} onClick={run(props.onNetwork)}>
          {props.online ? <Wifi size={17} /> : <WifiOff size={17} />}<span><strong>Network</strong><small>{props.online ? props.address : "Offline"}</small></span>
        </button>
        <button className={`cc-tile ${graphics.level !== "performance" ? "on" : ""}`} onClick={() => graphics.setPreference(nextGraphics)} title={`Switch to ${titleCase(nextGraphics)}`}>
          <Gauge size={17} /><span><strong>Graphics</strong><small>{titleCase(graphics.preference)}{graphics.preference === "auto" ? ` · ${graphics.level}` : ""}</small></span>
        </button>
      </div>
      <div className="cc-actions">
        <button onClick={run(props.onSettings)}><Settings2 size={15} /> Settings</button>
        <button onClick={run(props.onShortcuts)}><Keyboard size={15} /> Shortcuts</button>
        <button onClick={() => location.reload()}><RefreshCw size={15} /> Reload</button>
      </div>
    </div>
  );
}

function Meter({ onClick }: { onClick: () => void }) {
  const activity = useActivity();
  const cpu = activity.samples.slice(-24).map((s) => s.cpu);
  return (
    <button className="bar-meter" onClick={onClick} title={`Guest CPU ${activity.cpu}% · disk ${activity.disk}% busy · open System Monitor`}>
      <svg width="38" height="14" viewBox="0 0 38 14" aria-hidden>
        <path d={sparkPath(cpu, 38, 14, true)} className="spark-area" />
        <path d={sparkPath(cpu, 38, 14)} className="spark-line" />
      </svg>
      <span>{activity.cpu}%</span>
    </button>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 60000 - (Date.now() % 60000));
    };
    timer = setTimeout(tick, 60000 - (Date.now() % 60000));
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <span className="bar-date">{now.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</span>
      <strong className="bar-time">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong>
    </>
  );
}

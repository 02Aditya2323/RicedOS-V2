import { useEffect, useState } from "react";
import {
  Bell,
  Keyboard,
  LayoutGrid,
  LockKeyhole,
  Search,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Cpu,
  HardDrive,
  Columns3,
  AppWindow,
} from "lucide-react";
import { IconTux } from "../../icons";
import { useActivity, sparkPath } from "../../workspace/activity";
import { useNotices, markAllRead } from "../../workspace/notifications";
import { NotificationCenter } from "./Notifications";
import { APPS } from "../../workspace/apps";
import type { WindowItem } from "../../workspace/useDesktop";

export function TopBar({
  status,
  workspace,
  windows,
  activeWin,
  tiled,
  isMuted,
  volume,
  launcherHint,
  overviewHint,
  onLauncher,
  onOverview,
  onWorkspace,
  onToggleTiling,
  onToggleMute,
  onShortcuts,
  onSettings,
  onLock,
  onMonitor,
  username,
}: {
  status: string;
  workspace: number;
  windows: WindowItem[];
  activeWin?: WindowItem;
  tiled: boolean;
  isMuted: boolean;
  volume: number;
  launcherHint: string;
  overviewHint: string;
  onLauncher: () => void;
  onOverview: () => void;
  onWorkspace: (n: number) => void;
  onToggleTiling: () => void;
  onToggleMute: () => void;
  onShortcuts: () => void;
  onSettings: () => void;
  onLock: () => void;
  onMonitor: () => void;
  username: string;
}) {
  const [centerOpen, setCenterOpen] = useState(false);
  const notices = useNotices();
  const unread = notices.filter((n) => !n.read).length;
  useEffect(() => {
    if (!centerOpen) return;
    const close = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(".notification-center, .tb-clock, .tb-bell"))
        setCenterOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [centerOpen]);
  const toggleCenter = () => {
    setCenterOpen((open) => {
      if (!open) markAllRead();
      return !open;
    });
  };
  const running = status === "Linux running";
  const failed = status.startsWith("Linux failed");
  const ActiveIcon = activeWin ? APPS[activeWin.kind].icon : AppWindow;

  return (
    <header className="topbar">
      <div className="tb-group">
        <button className="tb-module tb-launcher" onClick={onLauncher} title={`Launcher (${launcherHint})`}>
          <IconTux size={19} className="tb-logo" />
          <span className="tb-brand">RicedOS</span>
          <span className="tb-search">
            <Search size={13} />
            <kbd>{launcherHint}</kbd>
          </span>
        </button>
        <nav className="tb-module tb-workspaces" aria-label="Workspaces">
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
                <span>{n}</span>
              </button>
            );
          })}
          <button className="tb-overview" onClick={onOverview} title={`Overview (${overviewHint})`} aria-label="Workspace overview">
            <LayoutGrid size={15} />
          </button>
        </nav>
        <div className="tb-module tb-window" title={activeWin?.path}>
          <ActiveIcon size={15} />
          <span>{activeWin ? activeWin.title : "Desktop"}</span>
        </div>
      </div>

      <button className="tb-module tb-clock" onClick={toggleCenter} aria-expanded={centerOpen}>
        <Clock />
      </button>

      <div className="tb-group tb-right">
        {!running && (
          <div className={`tb-module tb-status ${failed ? "failed" : "starting"}`} title={status}>
            <span className="tb-status-dot" />
            <span>{failed ? "Linux failed" : status.replace("...", "…")}</span>
          </div>
        )}
        {running && <ActivityModule onClick={onMonitor} />}
        <div className="tb-module tb-tray">
          <button onClick={onToggleTiling} title={tiled ? "Tiling on: click to float windows" : "Floating: click to tile windows"} className={tiled ? "on" : ""} aria-label="Toggle tiling">
            <Columns3 size={17} />
          </button>
          <button onClick={onToggleMute} title={isMuted ? "Wallpaper sound muted" : `Wallpaper sound ${Math.round(volume * 100)}%`} aria-label={isMuted ? "Unmute" : "Mute"}>
            {isMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <button onClick={onShortcuts} title="Keyboard shortcuts" aria-label="Keyboard shortcuts">
            <Keyboard size={17} />
          </button>
          <button className="tb-bell" onClick={toggleCenter} title="Notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
            <Bell size={17} />
            {unread > 0 && <span className="tb-badge">{unread > 9 ? "9+" : unread}</span>}
          </button>
          <button onClick={onSettings} title="Settings" aria-label="Settings">
            <SlidersHorizontal size={17} />
          </button>
        </div>
        <button className="tb-module tb-user" onClick={onLock} title={`Lock ${username}'s desktop`}>
          <span className="tb-avatar">{username.slice(0, 1).toUpperCase() || "U"}</span>
          <LockKeyhole size={15} />
        </button>
      </div>
      {centerOpen && <NotificationCenter onClose={() => setCenterOpen(false)} />}
    </header>
  );
}

function ActivityModule({ onClick }: { onClick: () => void }) {
  const activity = useActivity();
  const cpu = activity.samples.slice(-24).map((s) => s.cpu);
  return (
    <button className="tb-module tb-activity" onClick={onClick} title={`Guest CPU ${activity.cpu}% · disk ${activity.disk}% busy · open System Monitor`}>
      <Cpu size={15} />
      <svg width="44" height="16" viewBox="0 0 44 16" aria-hidden>
        <path d={sparkPath(cpu, 44, 16, true)} className="spark-area" />
        <path d={sparkPath(cpu, 44, 16)} className="spark-line" />
      </svg>
      <span className="tb-num">{activity.cpu}%</span>
      <HardDrive size={15} className={activity.disk > 0 ? "busy" : ""} />
      <span className="tb-num">{activity.disk}%</span>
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
      <span className="tb-date">{now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</span>
      <span className="tb-time">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
    </>
  );
}

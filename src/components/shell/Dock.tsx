import { useState } from "react";
import { Plus, X, Minus } from "lucide-react";
import { AppIcon } from "../AppIcon";
import { APPS, DOCK_APPS } from "../../workspace/apps";
import type { AppKind, WindowItem } from "../../workspace/useDesktop";
import { ContextMenu, type MenuEntry } from "./ContextMenu";

export function Dock({
  windows,
  workspace,
  activeId,
  onApp,
  onNew,
  onFocus,
  onClose,
  onMinimize,
  onWallpaper,
  onSettings,
  onOverview,
}: {
  windows: WindowItem[];
  workspace: number;
  activeId: string;
  /** Focus/cycle the app's windows on this workspace, or open one. */
  onApp: (kind: AppKind) => void;
  onNew: (kind: AppKind) => void;
  onFocus: (id: string) => void;
  onClose: (id: string) => void;
  onMinimize: (id: string) => void;
  onWallpaper: () => void;
  onSettings: () => void;
  onOverview: () => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; kind: AppKind } | null>(null);
  const menuEntries = (kind: AppKind): MenuEntry[] => {
    const list = windows.filter((w) => w.kind === kind);
    return [
      ...list.map((w) => ({
        label: `${w.title}${w.workspace !== workspace ? ` · WS ${w.workspace}` : ""}${w.isMinimized ? " (minimized)" : ""}`,
        icon: APPS[kind].icon,
        run: () => onFocus(w.id),
      })),
      ...(list.length ? ["divider" as const] : []),
      { label: `New ${APPS[kind].label} window`, icon: Plus, run: () => onNew(kind) },
      ...(list.length
        ? [
            { label: "Minimize all", icon: Minus, run: () => list.forEach((w) => onMinimize(w.id)) },
            { label: `Close all (${list.length})`, icon: X, danger: true, run: () => list.forEach((w) => onClose(w.id)) },
          ]
        : []),
    ];
  };

  return (
    <footer className="dock">
      <div className="dock-shelf">
        {DOCK_APPS.map((kind) => {
          const app = APPS[kind];
          const all = windows.filter((w) => w.kind === kind);
          const here = all.filter((w) => w.workspace === workspace);
          const focused = all.some((w) => w.id === activeId);
          return (
            <button
              key={kind}
              className={`dock-tile ${focused ? "focused" : ""}`}
              style={{ ["--app-tint" as string]: app.tint }}
              onClick={() => onApp(kind)}
              onAuxClick={(e) => e.button === 1 && onNew(kind)}
              onContextMenu={(e) => {
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({ x: r.left, y: r.top - 8 - Math.min(10, all.length + 3) * 32, kind });
              }}
              aria-label={`${app.label}${all.length ? `, ${all.length} open` : ""}`}
            >
              <AppIcon name={app.art} size={44} className="dock-art" />
              <span className="dock-label">
                {app.label}
                {all.length > 0 && <small>{all.length} open · right-click for more</small>}
              </span>
              {all.length > 0 && (
                <span className="dock-dots" aria-hidden>
                  {Array.from({ length: Math.min(3, all.length) }, (_, i) => (
                    <i key={i} className={i < here.length ? "here" : ""} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
        <span className="dock-sep" />
        <button className="dock-tile" style={{ ["--app-tint" as string]: "#e7a6f2" }} onClick={onWallpaper} aria-label="Wallpaper">
          <AppIcon name="wallpaper" size={44} className="dock-art" />
          <span className="dock-label">Wallpaper</span>
        </button>
        <button className="dock-tile" style={{ ["--app-tint" as string]: "#c6cddb" }} onClick={onSettings} aria-label="Settings">
          <AppIcon name="settings" size={44} className="dock-art" />
          <span className="dock-label">Settings</span>
        </button>
        <span className="dock-sep" />
        <button className="dock-tile" style={{ ["--app-tint" as string]: "#92b6ff" }} onClick={onOverview} aria-label="Workspace overview">
          <AppIcon name="apps" size={44} className="dock-art" />
          <span className="dock-label">Overview</span>
        </button>
      </div>
      {menu && (
        <ContextMenu x={menu.x} y={Math.max(8, menu.y)} entries={menuEntries(menu.kind)} onClose={() => setMenu(null)} />
      )}
    </footer>
  );
}

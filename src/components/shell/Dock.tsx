import { useState } from "react";
import { Image as ImageIcon, Settings2, LayoutGrid, Plus, X, Minus } from "lucide-react";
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
          const Icon = app.icon;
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
              <span className="dock-glyph">
                <Icon size={22} strokeWidth={1.8} />
              </span>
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
        <button className="dock-tile" style={{ ["--app-tint" as string]: "#bb9af7" }} onClick={onWallpaper} aria-label="Wallpaper">
          <span className="dock-glyph"><ImageIcon size={22} strokeWidth={1.8} /></span>
          <span className="dock-label">Wallpaper</span>
        </button>
        <button className="dock-tile" style={{ ["--app-tint" as string]: "#ff9e64" }} onClick={onSettings} aria-label="Settings">
          <span className="dock-glyph"><Settings2 size={22} strokeWidth={1.8} /></span>
          <span className="dock-label">Settings</span>
        </button>
        <span className="dock-sep" />
        <button className="dock-tile" style={{ ["--app-tint" as string]: "#c0caf5" }} onClick={onOverview} aria-label="Workspace overview">
          <span className="dock-glyph"><LayoutGrid size={21} strokeWidth={1.8} /></span>
          <span className="dock-label">Overview</span>
        </button>
      </div>
      {menu && (
        <ContextMenu x={menu.x} y={Math.max(8, menu.y)} entries={menuEntries(menu.kind)} onClose={() => setMenu(null)} />
      )}
    </footer>
  );
}

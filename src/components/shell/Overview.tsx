import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { desktopBounds, type WindowItem } from "../../workspace/useDesktop";
import { APPS } from "../../workspace/apps";
import { AppIcon } from "../AppIcon";

export function Overview({
  windows,
  workspace,
  activeId,
  wallpaper,
  onFocus,
  onSwitch,
  onSend,
  onCloseWindow,
  onClose,
}: {
  windows: WindowItem[];
  workspace: number;
  activeId: string;
  wallpaper: string;
  onFocus: (id: string) => void;
  onSwitch: (n: number) => void;
  onSend: (id: string, n: number) => void;
  onCloseWindow: (id: string) => void;
  onClose: () => void;
}) {
  const b = desktopBounds();
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (/^[1-4]$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
        onSwitch(Number(e.key));
        onClose();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, onSwitch]);

  return (
    <div className="overview" onPointerDown={onClose}>
      <div className="overview-title">
        <strong>Workspaces</strong>
        <span>Click a window to focus it · drag it to another workspace · 1–4 to switch · Esc to close</span>
      </div>
      <div className="overview-grid">
        {[1, 2, 3, 4].map((n) => {
          const list = windows
            .filter((w) => w.workspace === n)
            .sort((a, c) => a.zIndex - c.zIndex);
          return (
            <div
              key={n}
              className={`overview-ws ${n === workspace ? "current" : ""} ${dropTarget === n ? "drop" : ""}`}
              style={{ aspectRatio: `${b.width} / ${b.height}` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                onSwitch(n);
                onClose();
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDropTarget(n);
              }}
              onDragLeave={() => setDropTarget((t) => (t === n ? null : t))}
              onDrop={(e) => {
                e.preventDefault();
                setDropTarget(null);
                const id = e.dataTransfer.getData("text/ricedos-window");
                if (id) onSend(id, n);
              }}
            >
              <div className="overview-wallpaper" style={{ background: wallpaper }} />
              <span className="overview-ws-label">
                {n}
                <small>{list.length ? `${list.length} window${list.length > 1 ? "s" : ""}` : "empty"}</small>
              </span>
              {list.map((w) => {
                const app = APPS[w.kind];
                const Icon = app.icon;
                const rect = w.isMaximized
                  ? { left: "0%", top: "0%", width: "100%", height: "100%" }
                  : {
                      left: `${(w.x / b.width) * 100}%`,
                      top: `${(w.y / b.height) * 100}%`,
                      width: `${Math.min(100, (w.width / b.width) * 100)}%`,
                      height: `${Math.min(100, (w.height / b.height) * 100)}%`,
                    };
                return (
                  <div
                    key={w.id}
                    className={`overview-win ${w.id === activeId ? "active" : ""} ${w.isMinimized ? "minimized" : ""}`}
                    style={{ ...rect, ["--app-tint" as string]: app.tint }}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/ricedos-window", w.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onFocus(w.id);
                      onClose();
                    }}
                    title={`${w.title} — ${app.label}`}
                  >
                    <div className="overview-win-bar">
                      <Icon size={11} />
                      <span>{w.title}</span>
                      <button
                        aria-label={`Close ${w.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseWindow(w.id);
                        }}
                      >
                        <X size={10} />
                      </button>
                    </div>
                    <div className="overview-win-body">
                      <AppIcon name={app.art} size={34} />
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

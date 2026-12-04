import { useState, type ReactNode, type PointerEvent } from "react";
import { desktopBounds, type WindowItem } from "../workspace/useDesktop";
import { APPS } from "../workspace/apps";
import { AppIcon } from "./AppIcon";

type Geometry = Partial<Pick<WindowItem, "x" | "y" | "width" | "height">>;
type SnapZone = "left" | "right" | "max" | null;
type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const EDGES: Edge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
const MIN_W = 360;
const MIN_H = 220;
const SNAP_GAP = 10;
/** Space kept clear above the bottom edge so snapped windows do not sit under the dock. */
const DOCK_CLEARANCE = 74;

export function snapRect(zone: "left" | "right") {
  const b = desktopBounds();
  const width = (b.width - SNAP_GAP * 3) / 2;
  return {
    x: zone === "left" ? SNAP_GAP : SNAP_GAP * 2 + width,
    y: SNAP_GAP,
    width,
    height: b.height - SNAP_GAP * 2 - DOCK_CLEARANCE,
  };
}

export function WindowFrame({
  win,
  active,
  shown,
  tiled,
  onFocus,
  onClose,
  onMinimize,
  onMaximize,
  onGeometry,
  children,
}: {
  win: WindowItem;
  active: boolean;
  shown: boolean;
  tiled: boolean;
  onFocus: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onMaximize: () => void;
  onGeometry: (g: Geometry) => void;
  children: ReactNode;
}) {
  const [snap, setSnap] = useState<SnapZone>(null);
  const app = APPS[win.kind];
  const draggable = !win.isMaximized && !tiled;

  const begin = (e: PointerEvent<HTMLElement>, edge?: Edge) => {
    if (!draggable || e.button !== 0 || (e.target as HTMLElement).closest("button"))
      return;
    e.preventDefault();
    e.stopPropagation();
    onFocus();
    const handle = e.currentTarget;
    const frame = handle.closest<HTMLElement>(".desktop-window");
    if (!frame) return;
    frame.classList.add("moving-window");
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX,
      startY = e.clientY,
      b = desktopBounds(),
      topOffset = frame.parentElement?.getBoundingClientRect().top ?? 0;
    let pending: Geometry | null = null;
    let zone: SnapZone = null;

    const move = (event: globalThis.PointerEvent) => {
      const dx = event.clientX - startX,
        dy = event.clientY - startY;
      if (edge) {
        let { x, y, width, height } = win;
        if (edge.includes("e")) width = Math.min(b.width - x, Math.max(MIN_W, win.width + dx));
        if (edge.includes("s")) height = Math.min(b.height - y, Math.max(MIN_H, win.height + dy));
        if (edge.includes("w")) {
          const nextX = Math.max(0, Math.min(win.x + dx, win.x + win.width - MIN_W));
          width = win.width + (win.x - nextX);
          x = nextX;
        }
        if (edge.includes("n")) {
          const nextY = Math.max(0, Math.min(win.y + dy, win.y + win.height - MIN_H));
          height = win.height + (win.y - nextY);
          y = nextY;
        }
        pending = { x, y, width, height };
        Object.assign(frame.style, {
          left: `${x}px`,
          top: `${y}px`,
          width: `${width}px`,
          height: `${height}px`,
        });
        return;
      }
      pending = {
        x: Math.max(0, Math.min(b.width - 120, win.x + dx)),
        y: Math.max(0, Math.min(b.height - 40, win.y + dy)),
      };
      frame.style.transform = `translate(${pending.x! - win.x}px, ${pending.y! - win.y}px)`;
      const next: SnapZone =
        event.clientY - topOffset <= 4
          ? "max"
          : event.clientX <= 6
            ? "left"
            : event.clientX >= window.innerWidth - 6
              ? "right"
              : null;
      if (next !== zone) {
        zone = next;
        setSnap(next);
      }
    };
    const end = () => {
      frame.classList.remove("moving-window");
      setSnap(null);
      if (zone === "max") {
        if (!win.isMaximized) onMaximize();
      } else if (zone) {
        onGeometry(snapRect(zone));
      } else if (pending) {
        onGeometry(pending);
      }
      if (!edge)
        requestAnimationFrame(() => {
          frame.style.transform = "";
        });
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  const preview =
    snap === "max"
      ? { left: SNAP_GAP, top: SNAP_GAP, right: SNAP_GAP, bottom: SNAP_GAP }
      : snap
        ? (() => {
            const r = snapRect(snap);
            return { left: r.x, top: r.y, width: r.width, height: r.height };
          })()
        : null;

  return (
    <>
      {preview && <div className="snap-preview" style={preview} aria-hidden />}
      <section
        aria-label={win.title}
        className={[
          "desktop-window",
          `window-${win.kind}`,
          active ? "active-window" : "inactive-window",
          win.isMinimized && "window-minimized",
          win.isMaximized && "window-maximized",
          tiled && "tiled-window",
        ]
          .filter(Boolean)
          .join(" ")}
        onPointerDown={onFocus}
        aria-hidden={!shown || win.isMinimized}
        style={{
          display: shown ? undefined : "none",
          left: win.isMaximized ? 0 : win.x,
          top: win.isMaximized ? 0 : win.y,
          width: win.isMaximized ? "100%" : win.width,
          height: win.isMaximized ? "100%" : win.height,
          zIndex: win.zIndex,
          ["--app-tint" as string]: app.tint,
        }}
      >
        <div className="window-titlebar" onPointerDown={begin} onDoubleClick={onMaximize}>
          <div className="window-controls">
            <button className="window-dot dot-close" aria-label={`Close ${win.title}`} title="Close" onClick={onClose} />
            <button className="window-dot dot-minimize" aria-label={`Minimize ${win.title}`} title="Minimize" onClick={onMinimize} />
            <button
              className="window-dot dot-maximize"
              aria-label={`${win.isMaximized ? "Restore" : "Maximize"} ${win.title}`}
              title={win.isMaximized ? "Restore" : "Maximize"}
              onClick={onMaximize}
            />
          </div>
          <div className="window-title">
            <AppIcon name={app.art} size={16} className="window-title-icon" />
            <span>{win.title}</span>
          </div>
          <span className="window-kind">{app.label}</span>
        </div>
        <div className="app-window-body">{children}</div>
        {draggable &&
          EDGES.map((edge) => (
            <div
              key={edge}
              className={`window-edge edge-${edge}`}
              aria-hidden
              onPointerDown={(e) => begin(e, edge)}
            />
          ))}
      </section>
    </>
  );
}

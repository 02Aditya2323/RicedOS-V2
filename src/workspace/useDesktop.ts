import { useState, useRef, useCallback, useEffect } from "react";
import { safeLocalStorageGet, safeLocalStorageSet } from "../idbMedia";
export type AppKind = "terminal" | "files" | "editor" | "code" | "monitor" | "preview" | "viewer" | "software" | "database";
export interface WindowItem {
  id: string;
  kind: AppKind;
  title: string;
  path: string;
  workspace: number;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  isMinimized: boolean;
  isMaximized: boolean;
  /** Shell command typed into a terminal once its shell is ready. */
  command?: string;
}
export type CloseGuard = () => boolean;
/** Keep in sync with --topbar-h in src/styles/shell.css. */
export const TOPBAR_HEIGHT = 52;
export const desktopBounds = () => ({
  width: window.innerWidth,
  height: Math.max(200, window.innerHeight - TOPBAR_HEIGHT),
});
export function useDesktop() {
  const [windows, setWindows] = useState<WindowItem[]>([
    {
      id: "term-1",
      kind: "terminal",
      title: "Terminal 1",
      path: "/home/user",
      workspace: 1,
      x: 100,
      y: 40,
      width: 740,
      height: 460,
      zIndex: 10,
      isMinimized: false,
      isMaximized: false,
    },
  ]);
  const [activeWindowId, setActive] = useState("term-1");
  const [workspace, setWorkspace] = useState(1);
  const [tiled, setTiled] = useState(
    () => safeLocalStorageGet("weblinux_tiled") === "true",
  );
  useEffect(() => {
    safeLocalStorageSet("weblinux_tiled", String(tiled));
  }, [tiled]);
  const z = useRef(10),
    counter = useRef(1),
    guards = useRef(new Map<string, CloseGuard>());
  const focus = useCallback(
    (id: string) => {
      const target = windows.find((w) => w.id === id);
      if (!target) return;
      const next = ++z.current;
      setWorkspace(target.workspace);
      setActive(id);
      setWindows((ws) =>
        ws.map((w) =>
          w.id === id ? { ...w, zIndex: next, isMinimized: false } : w,
        ),
      );
    },
    [windows],
  );
  const open = useCallback(
    (kind: AppKind, path = "/home/user", options: { command?: string } = {}) => {
      const n = ++counter.current,
        id = `${kind}-${crypto.randomUUID()}`,
        b = desktopBounds();
      const item: WindowItem = {
        id,
        kind,
        path,
        workspace,
        title:
          kind === "terminal" ? `Terminal ${n}`
            : kind === "files" ? "Files"
              : kind === "code" ? "Code"
                : kind === "monitor" ? "System Monitor"
                  : kind === "preview" ? "Web Preview"
                    : kind === "software" ? "Software"
                      : kind === "database" && !path.includes(".") ? "SQLite Studio"
                        : path.split("/").pop()!,
        x: Math.max(0, Math.min(70 + (n % 6) * 30, b.width - 740)),
        y: Math.max(0, Math.min(30 + (n % 6) * 24, b.height - 460)),
        width: Math.min(820, b.width),
        height: Math.min(530, b.height),
        zIndex: ++z.current,
        isMinimized: false,
        isMaximized: false,
        command: options.command,
      };
      setWindows((ws) => {
        if (kind !== "terminal") return [...ws, item];
        // Number terminals by the lowest free slot, matching the virtual consoles in use.
        const used = new Set(ws.filter((w) => w.kind === "terminal").map((w) => Number(w.title.replace(/\D+/g, ""))));
        let slot = 1;
        while (used.has(slot)) slot++;
        return [...ws, { ...item, title: `Terminal ${slot}` }];
      });
      setActive(id);
      return id;
    },
    [workspace],
  );
  const close = useCallback((id: string) => {
    if (guards.current.get(id)?.() === false) return;
    setWindows((ws) => ws.filter((w) => w.id !== id));
    guards.current.delete(id);
  }, []);
  const guard = useCallback((id: string, fn: CloseGuard) => {
    guards.current.set(id, fn);
    return () => {
      guards.current.delete(id);
    };
  }, []);
  useEffect(() => {
    if (
      !windows.some(
        (w) =>
          w.id === activeWindowId &&
          !w.isMinimized &&
          w.workspace === workspace,
      )
    ) {
      setActive(
        [...windows]
          .filter((w) => !w.isMinimized && w.workspace === workspace)
          .sort((a, b) => b.zIndex - a.zIndex)[0]?.id || "",
      );
    }
  }, [windows, activeWindowId, workspace]);
  const minimize = (id: string) =>
    setWindows((ws) =>
      ws.map((w) => (w.id === id ? { ...w, isMinimized: true } : w)),
    );
  const maximize = (id: string) =>
    setWindows((ws) =>
      ws.map((w) => (w.id === id ? { ...w, isMaximized: !w.isMaximized } : w)),
    );
  const geometry = useCallback(
    (
      id: string,
      change: Partial<Pick<WindowItem, "x" | "y" | "width" | "height">>,
    ) => {
      setWindows((ws) =>
        ws.map((w) => (w.id === id ? { ...w, ...change } : w)),
      );
    },
    [],
  );
  /** Apps that know a better title (a page title, a file name) report it here. */
  const retitle = useCallback((id: string, title: string) => {
    setWindows((ws) => ws.map((w) => (w.id === id && w.title !== title ? { ...w, title } : w)));
  }, []);
  const [viewport, setViewport] = useState(desktopBounds);
  useEffect(() => {
    const resize = () => setViewport(desktopBounds());
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const visible = windows.filter(
    (w) => !w.isMinimized && w.workspace === workspace,
  );
  const cols =
    visible.length <= 1
      ? 1
      : visible.length <= 6
        ? 2
        : Math.ceil(Math.sqrt(visible.length));
  const columnCounts = Array.from({ length: cols }, (_, column) => {
    if (visible.length === 3) return column === 0 ? 1 : 2;
    return (
      Math.floor(visible.length / cols) +
      (column < visible.length % cols ? 1 : 0)
    );
  });
  const arranged = windows.map((w) => {
    const i = visible.findIndex((v) => v.id === w.id);
    if (tiled && i >= 0 && !w.isMaximized) {
      let column = 0,
        offset = 0;
      while (i >= offset + columnCounts[column])
        offset += columnCounts[column++];
      const row = i - offset;
      const rows = columnCounts[column];
      const gap = 12;
      const width = (viewport.width - gap * (cols + 1)) / cols;
      const height = (viewport.height - 78 - gap * (rows + 1)) / rows;
      return {
        ...w,
        x: gap + column * (width + gap),
        y: gap + row * (height + gap),
        width,
        height,
      };
    }
    return {
      ...w,
      x: Math.max(0, Math.min(w.x, viewport.width - 120)),
      y: Math.max(0, Math.min(w.y, viewport.height - 60)),
      width: Math.min(w.width, viewport.width),
      height: Math.min(w.height, viewport.height),
    };
  });
  const switchWorkspace = (target: number) => {
    if (target >= 1 && target <= 4) setWorkspace(target);
  };
  const sendToWorkspace = (id: string, target: number) => {
    if (target < 1 || target > 4) return;
    setWindows((current) =>
      current.map((w) => (w.id === id ? { ...w, workspace: target } : w)),
    );
    setWorkspace(target);
    setActive(id);
  };
  type Direction = "left" | "right" | "up" | "down";
  const neighbour = (direction: Direction) => {
    const source = arranged.find(
      (w) => w.id === activeWindowId && w.workspace === workspace,
    );
    if (!source) return undefined;
    const sx = source.x + source.width / 2,
      sy = source.y + source.height / 2;
    return arranged
      .filter(
        (w) =>
          w.id !== source.id && w.workspace === workspace && !w.isMinimized,
      )
      .map((w) => {
        const dx = w.x + w.width / 2 - sx,
          dy = w.y + w.height / 2 - sy;
        const primary =
          direction === "left"
            ? -dx
            : direction === "right"
              ? dx
              : direction === "up"
                ? -dy
                : dy;
        const secondary =
          direction === "left" || direction === "right"
            ? Math.abs(dy)
            : Math.abs(dx);
        return { w, primary, secondary };
      })
      .filter((candidate) => candidate.primary > 1)
      .sort(
        (a, b) => a.primary + a.secondary * 0.6 - b.primary - b.secondary * 0.6,
      )[0]?.w;
  };
  const focusDirection = (direction: Direction) => {
    const target = neighbour(direction);
    if (target) focus(target.id);
  };
  const moveDirection = (direction: Direction) => {
    if (!activeWindowId) return;
    if (!tiled) {
      const delta = 48;
      geometry(
        activeWindowId,
        direction === "left"
          ? {
              x: Math.max(
                0,
                (arranged.find((w) => w.id === activeWindowId)?.x || 0) - delta,
              ),
            }
          : direction === "right"
            ? {
                x:
                  (arranged.find((w) => w.id === activeWindowId)?.x || 0) +
                  delta,
              }
            : direction === "up"
              ? {
                  y: Math.max(
                    0,
                    (arranged.find((w) => w.id === activeWindowId)?.y || 0) -
                      delta,
                  ),
                }
              : {
                  y:
                    (arranged.find((w) => w.id === activeWindowId)?.y || 0) +
                    delta,
                },
      );
      return;
    }
    const target = neighbour(direction);
    if (!target) return;
    setWindows((current) => {
      const copy = [...current];
      const a = copy.findIndex((w) => w.id === activeWindowId),
        b = copy.findIndex((w) => w.id === target.id);
      if (a >= 0 && b >= 0) [copy[a], copy[b]] = [copy[b], copy[a]];
      return copy;
    });
  };
  return {
    windows: arranged,
    activeWindowId,
    open,
    focus,
    close,
    minimize,
    maximize,
    geometry,
    retitle,
    guard,
    tiled,
    setTiled,
    workspace,
    switchWorkspace,
    sendToWorkspace,
    focusDirection,
    moveDirection,
  };
}

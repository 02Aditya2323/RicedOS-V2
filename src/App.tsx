import {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  Component,
  ErrorInfo,
  ReactNode,
  Fragment,
  lazy,
  Suspense,
} from "react";
import { LinuxRuntime } from "./LinuxRuntime";
import { useDesktop, type AppKind } from "./workspace/useDesktop";
import { WindowFrame } from "./components/WindowFrame";
import { TerminalView } from "./components/TerminalView";
import { FileManager } from "./components/FileManager";
import { TextEditor } from "./components/TextEditor";
const CodeEditor = lazy(() => import("./components/CodeEditor").then((module) => ({ default: module.CodeEditor })));
const SystemMonitor = lazy(() => import("./components/SystemMonitor").then((module) => ({ default: module.SystemMonitor })));
import "@xterm/xterm/css/xterm.css";
import {
  Image as IconWallpaper,
  Settings2 as IconSettings,
  Keyboard,
  X,
  LockKeyhole,
  LayoutGrid,
  Columns3,
  SquareTerminal,
  Palette,
  HardDrive,
  ArrowRightLeft,
  AppWindow,
  FolderOpen,
  Code2,
  RefreshCw,
  Terminal as TerminalIcon,
  Monitor,
  Gauge,
} from "lucide-react";
import { usePersonalization } from "./workspace/usePersonalization";
import { isVideoMedia, RICE_PRESETS } from "./workspace/presets";
const Settings = lazy(() => import("./components/Settings").then((module) => ({ default: module.Settings })));
import { safeLocalStorageGet } from "./idbMedia";
import { findShortcut, formatShortcut, SHORTCUTS, useShortcuts } from "./workspace/shortcuts";
import { APPS, DOCK_APPS } from "./workspace/apps";
import { notify } from "./workspace/notifications";
import { TopBar } from "./components/shell/TopBar";
import { Dock } from "./components/shell/Dock";
import { Launcher, type LauncherItem } from "./components/shell/Launcher";
import { Overview } from "./components/shell/Overview";
import { Toasts } from "./components/shell/Notifications";
import { ContextMenu, type MenuEntry } from "./components/shell/ContextMenu";
import { BootScreen } from "./components/shell/BootScreen";
import { useGraphics } from "./workspace/graphics";

const HOME_NOTES = "/home/user/ricedos-notes.txt";
const ALT_NOTES = "/home/user/ricedos-notes-2.txt";
const FALLBACK_NOTES = "/tmp/ricedos-notes-user.txt";
type SettingsTab = "wallpaper" | "appearance" | "terminal" | "keyboard" | "system";

function App({
  username,
  onLock,
  locked,
}: {
  username: string;
  onLock: () => void;
  locked: boolean;
}) {
  const desktop = useDesktop();
  const shortcuts = useShortcuts();
  const { windows, activeWindowId } = desktop;
  const personalization = usePersonalization();
  const {
    showSettings,
    setShowSettings,
    setSettingsTab,
    wallpaper,
    wallpaperType,
    bgmAudio,
    isMuted,
    setIsMuted,
    wallpaperVolume,
    accentColor,
    setAccentColor,
    glassOpacity,
    setGlassOpacity,
    glassBlur,
    setGlassBlur,
    fontSize,
    termTextColor,
    setTermTextColor,
    videoRef,
    audioRef,
  } = personalization;

  const graphics = useGraphics();
  const [status, setStatus] = useState(() => LinuxRuntime.getInstance().getStatus());
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [desktopMenu, setDesktopMenu] = useState<{ x: number; y: number } | null>(null);

  // ---- Window actions -------------------------------------------------------
  const openTerminal = useCallback(
    (path = "/home/user", command?: string) => {
      return desktop.open("terminal", path, { command });
    },
    [windows, desktop.open],
  );
  const openFiles = (path = "/home/user") => desktop.open("files", path);
  const openCode = (path = "/home/user") => {
    const existing = windows.find((win) => win.kind === "code" && win.workspace === desktop.workspace);
    if (!existing) return desktop.open("code", path);
    desktop.focus(existing.id);
    if (path !== "/home/user")
      window.dispatchEvent(new CustomEvent("ricedos-code-open", { detail: { id: existing.id, path } }));
    return existing.id;
  };
  const openMonitor = () => {
    const existing = windows.find((win) => win.kind === "monitor" && win.workspace === desktop.workspace);
    if (existing) desktop.focus(existing.id);
    else desktop.open("monitor");
  };
  const openNotes = () => {
    const saved = safeLocalStorageGet("weblinux_notes_path");
    desktop.open("editor", saved && [ALT_NOTES, FALLBACK_NOTES].includes(saved) ? saved : HOME_NOTES);
  };
  const openNew = (kind: AppKind) => {
    if (kind === "terminal") openTerminal();
    else if (kind === "files") openFiles();
    else if (kind === "code") desktop.open("code");
    else if (kind === "editor") openNotes();
    else desktop.open("monitor");
  };
  /** Dock behaviour: focus the app on this workspace, cycle through its windows, or launch it. */
  const activateApp = (kind: AppKind) => {
    const here = windows
      .filter((w) => w.kind === kind && w.workspace === desktop.workspace)
      .sort((a, b) => b.zIndex - a.zIndex);
    if (!here.length) return openNew(kind);
    const active = here.find((w) => w.id === activeWindowId);
    if (!active) return desktop.focus(here.find((w) => !w.isMinimized)?.id ?? here[0].id);
    if (here.length > 1) return desktop.focus(here[here.length - 1].id);
    desktop.minimize(active.id);
  };
  const openSettings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setShowSettings(true);
  };
  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      videoRef.current?.play().catch(() => {});
      audioRef.current?.play().catch(() => {});
    }
  };

  // ---- Runtime status → notifications ---------------------------------------
  const announced = useRef(false);
  useEffect(() => {
    const runtime = LinuxRuntime.getInstance();
    const update = () => {
      const next = runtime.getStatus();
      setStatus(next);
      if (announced.current) return;
      if (next === "Linux running") {
        announced.current = true;
        notify("Linux is ready", { tone: "success", body: runtime.getJournal().restored ? "Your saved Linux changes were restored. New changes are saved in this browser." : "A real Linux kernel is running. Files you change are saved in this browser." });
      } else if (next.startsWith("Linux failed")) {
        announced.current = true;
        notify("Linux failed to start", { tone: "error", body: next.replace(/^Linux failed:\s*/, "") });
      }
    };
    runtime.addEventListener("status", update);
    update();
    // Start the machine right away; windows attach as soon as Linux is up.
    void runtime.initBase().catch(() => undefined);
    const restarted = () => notify("Guest agent restarted", { tone: "error", body: "Open terminals were closed. Files are unaffected." });
    runtime.addEventListener("agent-restart", restarted);
    return () => { runtime.removeEventListener("status", update); runtime.removeEventListener("agent-restart", restarted); };
  }, []);

  // ---- Keyboard shortcuts ---------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (locked) return;
      if (e.key === "Escape") {
        if (document.querySelector(".keybinding-capture.recording")) return;
        if (launcherOpen || overviewOpen) return; // those overlays close themselves
        setShowShortcuts(false);
        setDesktopMenu(null);
        if (showSettings) setShowSettings(false);
        return;
      }
      const action = findShortcut(shortcuts.bindings, e);
      if (!action) return;
      if (action === "launcher") {
        e.preventDefault();
        setOverviewOpen(false);
        setLauncherOpen((open) => !open);
        return;
      }
      if (action === "overview") {
        e.preventDefault();
        setLauncherOpen(false);
        setOverviewOpen((open) => !open);
        return;
      }
      if (showSettings || showShortcuts || launcherOpen || overviewOpen) return;
      const editable =
        e.target instanceof HTMLElement && !!e.target.closest(".editor-app textarea, .files-app input");
      if (editable && /^(focus|move|maximize|minimize)/.test(action)) return;
      e.preventDefault();
      if (action === "terminal") openTerminal();
      else if (action === "files") openFiles();
      else if (action === "notes") openNotes();
      else if (action === "code") openCode();
      else if (action === "toggleTiling") desktop.setTiled(!desktop.tiled);
      else if (action === "close" && activeWindowId) desktop.close(activeWindowId);
      else if (action === "maximize" && activeWindowId) desktop.maximize(activeWindowId);
      else if (action === "minimize" && activeWindowId) desktop.minimize(activeWindowId);
      else if (action === "shortcutHelp") setShowShortcuts(true);
      else if (action.startsWith("workspace")) desktop.switchWorkspace(Number(action.slice(-1)));
      else if (action.startsWith("sendWorkspace") && activeWindowId)
        desktop.sendToWorkspace(activeWindowId, Number(action.slice(-1)));
      else if (action.startsWith("focus"))
        desktop.focusDirection(action.slice(5).toLowerCase() as "left" | "right" | "up" | "down");
      else if (action.startsWith("move"))
        desktop.moveDirection(action.slice(4).toLowerCase() as "left" | "right" | "up" | "down");
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  });

  // ---- Media follows the lock screen ----------------------------------------
  useEffect(() => {
    if (locked) {
      videoRef.current?.pause();
      audioRef.current?.pause();
    } else {
      videoRef.current?.play().catch(() => {});
      if (!isMuted) audioRef.current?.play().catch(() => {});
    }
  }, [locked]);

  // Video wallpapers cost a decode plus a repaint of every blurred layer per frame,
  // so they pause whenever the tab is hidden and are replaced by the poster in performance mode.
  const showVideo = graphics.level !== "performance";
  useEffect(() => {
    const visibility = () => {
      if (document.hidden) {
        videoRef.current?.pause();
        audioRef.current?.pause();
      } else if (!locked) {
        videoRef.current?.play().catch(() => {});
        if (!isMuted) audioRef.current?.play().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [locked, isMuted]);

  // Hyprland-style workspace switch: incoming windows slide in from the direction travelled.
  const canvasRef = useRef<HTMLElement>(null);
  const previousWorkspace = useRef(desktop.workspace);
  useEffect(() => {
    const from = previousWorkspace.current;
    previousWorkspace.current = desktop.workspace;
    if (from === desktop.workspace || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const direction = desktop.workspace > from ? 1 : -1;
    canvasRef.current
      ?.querySelectorAll<HTMLElement>(".desktop-window:not(.window-minimized)")
      .forEach((el) => {
        if (el.style.display === "none") return;
        // Un-hiding restarts the CSS pop-in; a workspace switch should only slide.
        el.getAnimations().forEach((a) => a instanceof CSSAnimation && a.cancel());
        el.animate(
          [
            { transform: `translateX(${direction * 80}px)`, opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 320, easing: "cubic-bezier(0.05, 0.9, 0.1, 1.05)" },
        );
      });
  }, [desktop.workspace]);

  const activeWin = windows.find((w) => w.id === activeWindowId);
  const themeStyles = {
    "--accent-color": accentColor,
    "--accent-glow": `${accentColor}55`,
    "--accent-soft": `${accentColor}22`,
    "--glass-blur": `${glassBlur}px`,
    "--window-bg": `rgba(10, 13, 22, ${glassOpacity})`,
    // Terminals keep a minimum tint so text stays readable on bright wallpapers.
    "--terminal-bg": `rgba(8, 11, 20, ${Math.max(glassOpacity, graphics.level === "quality" ? 0.22 : 0.42)})`,
  } as React.CSSProperties;
  const isGradientWallpaper = wallpaper.startsWith("linear-gradient") || wallpaper.startsWith("radial-gradient");
  const wallpaperCss =
    wallpaperType === "gradient" || isGradientWallpaper
      ? wallpaper
      : wallpaperType === "video"
        ? `url("/wallpaper.jpeg") center / cover`
        : `url("${wallpaper}") center / cover`;

  // ---- Launcher catalogue ---------------------------------------------------
  const hint = (id: keyof typeof shortcuts.bindings) => formatShortcut(shortcuts.bindings[id]);
  const launcherItems = useMemo<LauncherItem[]>(() => {
    const items: LauncherItem[] = [];
    for (const kind of DOCK_APPS) {
      const app = APPS[kind];
      items.push({
        id: `app-${kind}`,
        title: app.label,
        subtitle: app.description,
        group: "Applications",
        icon: app.icon,
        tint: app.tint,
        hint: kind === "terminal" ? hint("terminal") : kind === "files" ? hint("files") : kind === "code" ? hint("code") : kind === "editor" ? hint("notes") : undefined,
        run: () => openNew(kind),
      });
    }
    for (const w of windows) {
      const app = APPS[w.kind];
      items.push({
        id: `win-${w.id}`,
        title: w.title,
        subtitle: `${app.label} · workspace ${w.workspace}${w.isMinimized ? " · minimized" : ""}`,
        group: "Open windows",
        icon: AppWindow,
        tint: app.tint,
        keywords: `window switch ${app.label}`,
        run: () => desktop.focus(w.id),
      });
    }
    const actions: Omit<LauncherItem, "group">[] = [
      { id: "act-overview", title: "Workspace overview", subtitle: "See every workspace and window", icon: LayoutGrid, hint: hint("overview"), run: () => setOverviewOpen(true) },
      { id: "act-tile", title: desktop.tiled ? "Float windows" : "Tile windows", subtitle: "Toggle the tiling layout", icon: Columns3, hint: hint("toggleTiling"), keywords: "layout hyprland", run: () => desktop.setTiled(!desktop.tiled) },
      { id: "act-lock", title: "Lock screen", subtitle: `Lock ${username}'s desktop`, icon: LockKeyhole, run: onLock },
      { id: "act-keys", title: "Keyboard shortcuts", subtitle: "Show every binding", icon: Keyboard, hint: hint("shortcutHelp"), run: () => setShowShortcuts(true) },
      { id: "act-wall", title: "Change wallpaper", subtitle: "Images, videos and gradients", icon: IconWallpaper, keywords: "background", run: () => openSettings("wallpaper") },
      { id: "act-appear", title: "Appearance settings", subtitle: "Accent colour, glass and blur", icon: Palette, keywords: "theme rice", run: () => openSettings("appearance") },
      { id: "act-term", title: "Terminal settings", subtitle: "Font size and colours", icon: SquareTerminal, run: () => openSettings("terminal") },
      { id: "act-keybind", title: "Edit keybindings", icon: Keyboard, run: () => openSettings("keyboard") },
      { id: "act-storage", title: "Storage, backups and snapshots", subtitle: "Back up /home/user", icon: HardDrive, keywords: "system backup snapshot network", run: () => openSettings("system") },
      { id: "act-reload", title: "Reload RicedOS", subtitle: "Restart the browser session", icon: RefreshCw, keywords: "restart reboot", run: () => location.reload() },
    ];
    for (const level of ["auto", "quality", "balanced", "performance"] as const)
      actions.push({
        id: `gfx-${level}`,
        title: `Graphics: ${level[0].toUpperCase()}${level.slice(1)}${graphics.preference === level ? " (current)" : ""}`,
        subtitle: level === "performance" ? "No blur, still wallpaper — smoothest on any machine" : level === "balanced" ? "Blur only on the focused window" : level === "quality" ? "Full glass effects everywhere" : "Pick automatically for this device",
        icon: Gauge,
        keywords: "performance lag smooth fps blur graphics",
        run: () => graphics.setPreference(level),
      });
    for (const a of actions) items.push({ ...a, group: "Actions" });
    for (let n = 1; n <= 4; n++) {
      items.push({ id: `ws-${n}`, title: `Switch to workspace ${n}`, group: "Workspaces", icon: Monitor, hint: hint(`workspace${n}` as keyof typeof shortcuts.bindings), run: () => desktop.switchWorkspace(n) });
      if (activeWin && activeWin.workspace !== n)
        items.push({ id: `send-${n}`, title: `Move “${activeWin.title}” to workspace ${n}`, group: "Workspaces", icon: ArrowRightLeft, run: () => desktop.sendToWorkspace(activeWin.id, n) });
    }
    for (const preset of RICE_PRESETS)
      items.push({
        id: `rice-${preset.name}`,
        title: `Rice: ${preset.name}`,
        subtitle: preset.description,
        group: "Themes",
        icon: Palette,
        tint: preset.accent,
        keywords: "theme preset colour",
        run: () => {
          setAccentColor(preset.accent);
          setGlassOpacity(preset.opacity);
          setGlassBlur(preset.blur);
          setTermTextColor(preset.terminal);
          notify(`Applied ${preset.name}`, { tone: "success", duration: 2500 });
        },
      });
    return items;
  }, [windows, desktop, shortcuts.bindings, activeWin, username, graphics.preference]);

  const dynamicItems = useCallback((query: string): LauncherItem[] => {
    const out: LauncherItem[] = [];
    const command = query.startsWith(">") ? query.slice(1).trim() : query;
    const path = query.startsWith("~") ? `/home/user${query.slice(1)}` : query;
    if (path.startsWith("/") && !path.includes("\n")) {
      out.push(
        { id: "dyn-files", title: `Open ${path} in Files`, group: "Go to", icon: FolderOpen, tint: APPS.files.tint, run: () => openFiles(path.replace(/\/$/, "") || "/") },
        { id: "dyn-code", title: `Open ${path} in Code`, group: "Go to", icon: Code2, tint: APPS.code.tint, run: () => openCode(path.endsWith("/") ? path : path) },
        { id: "dyn-cd", title: `Open a terminal in ${path}`, group: "Go to", icon: TerminalIcon, tint: APPS.terminal.tint, run: () => openTerminal(path.replace(/\/$/, "") || "/") },
      );
    }
    if (command)
      out.push({
        id: "dyn-run",
        title: `Run “${command}”`,
        subtitle: "Opens a new terminal and runs this command",
        group: "Shell",
        icon: TerminalIcon,
        tint: APPS.terminal.tint,
        run: () => openTerminal("/home/user", command),
      });
    return out;
  }, [windows, desktop]);

  const desktopEntries: MenuEntry[] = [
    { label: "New Terminal", icon: APPS.terminal.icon, hint: hint("terminal"), run: () => openTerminal() },
    { label: "Open Files", icon: APPS.files.icon, hint: hint("files"), run: () => openFiles() },
    { label: "Open Code", icon: APPS.code.icon, hint: hint("code"), run: () => openCode() },
    "divider",
    { label: "Launcher…", icon: AppWindow, hint: hint("launcher"), run: () => setLauncherOpen(true) },
    { label: "Workspace overview", icon: LayoutGrid, hint: hint("overview"), run: () => setOverviewOpen(true) },
    { label: desktop.tiled ? "Float windows" : "Tile windows", icon: Columns3, hint: hint("toggleTiling"), run: () => desktop.setTiled(!desktop.tiled) },
    "divider",
    { label: "Change wallpaper…", icon: IconWallpaper, run: () => openSettings("wallpaper") },
    { label: "Appearance…", icon: Palette, run: () => openSettings("appearance") },
    { label: "Settings…", icon: IconSettings, run: () => openSettings("system") },
  ];

  return (
    <div className="desktop-environment" style={themeStyles} data-fx={graphics.level}>
      <div
        className="desktop-wallpaper"
        style={{
          backgroundImage:
            wallpaperType === "gradient" || isGradientWallpaper
              ? wallpaper
              : wallpaperType === "video"
                ? `url("/wallpaper.jpeg")`
                : `url("${wallpaper}")`,
        }}
      />
      {showVideo && (wallpaperType === "video" || isVideoMedia(wallpaper, wallpaperType)) && (
        <video
          ref={videoRef}
          key={wallpaper}
          className="desktop-wallpaper-video"
          src={wallpaper}
          autoPlay
          loop
          muted={isMuted}
          playsInline
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          preload="auto"
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            vid.play().catch(() => {
              vid.muted = true;
              setIsMuted(true);
              vid.play().catch(() => {});
            });
          }}
        />
      )}
      {bgmAudio && <audio ref={audioRef} key={bgmAudio} src={bgmAudio} autoPlay loop muted={isMuted} />}
      <div className="desktop-overlay" />

      <TopBar
        status={status}
        workspace={desktop.workspace}
        windows={windows}
        activeWin={activeWin}
        tiled={desktop.tiled}
        isMuted={isMuted}
        volume={wallpaperVolume}
        launcherHint={hint("launcher")}
        overviewHint={hint("overview")}
        onLauncher={() => setLauncherOpen(true)}
        onOverview={() => setOverviewOpen(true)}
        onWorkspace={desktop.switchWorkspace}
        onToggleTiling={() => desktop.setTiled(!desktop.tiled)}
        onToggleMute={toggleMute}
        onShortcuts={() => setShowShortcuts(true)}
        onSettings={() => setShowSettings(!showSettings)}
        onLock={onLock}
        onMonitor={openMonitor}
        username={username}
      />

      <main
        ref={canvasRef}
        className="desktop-canvas"
        onContextMenu={(e) => {
          if (e.target instanceof Element && e.target.closest(".desktop-window, .context-menu")) return;
          e.preventDefault();
          setDesktopMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <div className="desktop-icons" role="toolbar" aria-label="Desktop shortcuts">
          {(
            [
              { label: "Terminal", kind: "terminal", run: () => openTerminal() },
              { label: "Files", kind: "files", run: () => openFiles() },
              { label: "Code", kind: "code", run: () => openCode() },
              { label: "Notes", kind: "editor", run: openNotes },
              { label: "Monitor", kind: "monitor", run: openMonitor },
            ] as const
          ).map((item) => {
            const Icon = APPS[item.kind].icon;
            return (
              <button key={item.label} className="desktop-icon" onClick={item.run} style={{ ["--app-tint" as string]: APPS[item.kind].tint }} title={APPS[item.kind].description}>
                <span className="desktop-icon-glyph"><Icon size={24} strokeWidth={1.7} /></span>
                <span className="desktop-icon-label">{item.label}</span>
              </button>
            );
          })}
        </div>

        {windows.length > 0 && !windows.some((w) => w.workspace === desktop.workspace) && (
          <div className="desktop-empty-hint" aria-hidden>
            <strong>Workspace {desktop.workspace} is empty</strong>
            <span>
              Press <kbd>{hint("launcher")}</kbd> to launch an app, or right-click the desktop.
            </span>
          </div>
        )}

        {windows.map((win) => (
          <WindowFrame
            key={win.id}
            win={win}
            active={win.id === activeWindowId}
            shown={win.workspace === desktop.workspace}
            tiled={desktop.tiled}
            onFocus={() => {
              if (win.id !== activeWindowId) desktop.focus(win.id);
            }}
            onClose={() => desktop.close(win.id)}
            onMinimize={() => desktop.minimize(win.id)}
            onMaximize={() => desktop.maximize(win.id)}
            onGeometry={(g) => desktop.geometry(win.id, g)}
          >
            {win.kind === "terminal" ? (
              <TerminalView
                id={win.id}
                cwd={win.path}
                command={win.command}
                fontSize={fontSize}
                color={termTextColor}
                active={win.id === activeWindowId && !showSettings && !launcherOpen}
                hidden={win.isMinimized || win.workspace !== desktop.workspace}
              />
            ) : win.kind === "files" ? (
              <FileManager
                initialPath={win.path}
                hidden={win.isMinimized || win.workspace !== desktop.workspace}
                active={win.id === activeWindowId}
                onTerminal={(path) => openTerminal(path)}
                onCode={(path) => openCode(`${path.replace(/\/$/, "")}/`)}
                onEdit={(path) => openCode(path)}
              />
            ) : win.kind === "code" ? (
              <Suspense fallback={<div className="app-empty">Loading Code…</div>}>
                <CodeEditor windowId={win.id} initialPath={win.path} registerClose={(fn) => desktop.guard(win.id, fn)} onTerminal={(path) => openTerminal(path)} />
              </Suspense>
            ) : win.kind === "monitor" ? (
              <Suspense fallback={<div className="app-empty">Loading monitor…</div>}>
                <SystemMonitor hidden={win.isMinimized || win.workspace !== desktop.workspace} />
              </Suspense>
            ) : (
              <TextEditor
                path={win.path}
                createIfMissing={[HOME_NOTES, ALT_NOTES, FALLBACK_NOTES].includes(win.path)}
                registerClose={(fn) => desktop.guard(win.id, fn)}
              />
            )}
          </WindowFrame>
        ))}
      </main>

      <Dock
        windows={windows}
        workspace={desktop.workspace}
        activeId={activeWindowId}
        onApp={activateApp}
        onNew={openNew}
        onFocus={desktop.focus}
        onClose={desktop.close}
        onMinimize={desktop.minimize}
        onWallpaper={() => openSettings("wallpaper")}
        onSettings={() => openSettings("appearance")}
        onOverview={() => setOverviewOpen(true)}
      />

      <Toasts />
      {desktopMenu && (
        <ContextMenu x={desktopMenu.x} y={desktopMenu.y} entries={desktopEntries} onClose={() => setDesktopMenu(null)} />
      )}
      {launcherOpen && (
        <Launcher items={launcherItems} dynamic={dynamicItems} onClose={() => setLauncherOpen(false)} />
      )}
      {overviewOpen && (
        <Overview
          windows={windows}
          workspace={desktop.workspace}
          activeId={activeWindowId}
          wallpaper={wallpaperCss}
          onFocus={desktop.focus}
          onSwitch={desktop.switchWorkspace}
          onSend={(id, n) => desktop.sendToWorkspace(id, n)}
          onCloseWindow={desktop.close}
          onClose={() => setOverviewOpen(false)}
        />
      )}

      {showSettings && <Suspense fallback={null}><Settings model={personalization} windows={windows} shortcuts={shortcuts} username={username} onLock={onLock} /></Suspense>}
      {showShortcuts && (
        <div className="shortcut-backdrop" onClick={() => setShowShortcuts(false)}>
          <div className="shortcut-panel" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
            <header>
              <div>
                <Keyboard size={20} />
                <strong>Keyboard shortcuts</strong>
              </div>
              <button onClick={() => setShowShortcuts(false)} aria-label="Close shortcuts">
                <X size={18} />
              </button>
            </header>
            <p>
              Change any binding in Settings → Keyboard. On Mac, Option (⌥) is the default desktop modifier; on
              Windows and Linux, Ctrl+Alt is the default. Right-click the desktop or a dock icon for more actions.
            </p>
            <div className="shortcut-grid">
              {SHORTCUTS.map((item) => (
                <Fragment key={item.id}>
                  <span>{item.label}</span>
                  <kbd>{formatShortcut(shortcuts.bindings[item.id])}</kbd>
                </Fragment>
              ))}
            </div>
            <button
              className="shortcut-edit-link"
              onClick={() => {
                setShowShortcuts(false);
                openSettings("keyboard");
              }}
            >
              Edit keybindings
            </button>
          </div>
        </div>
      )}
      <BootScreen status={status} username={username} />
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("RicedOS caught an error:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="recovery-screen">
          <h2>RicedOS Desktop Recovery</h2>
          <p>{this.state.error?.message || "An unexpected error occurred."}</p>
          <button
            onClick={() => {
              Object.keys(localStorage)
                .filter((key) => key.startsWith("weblinux_"))
                .forEach((key) => localStorage.removeItem(key));
              window.location.reload();
            }}
          >
            Reset Settings & Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function Root({ username, onLock, locked }: { username: string; onLock: () => void; locked: boolean }) {
  return (
    <ErrorBoundary>
      <App username={username} onLock={onLock} locked={locked} />
    </ErrorBoundary>
  );
}

import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { LinuxRuntime, type ShellState } from "../LinuxRuntime";
import { ClipboardCopy, ClipboardPaste, RotateCcw } from "lucide-react";
import { notify } from "../workspace/notifications";

const FONT = "'JetBrains Mono Variable', 'JetBrains Mono', Menlo, monospace";

// Tokyo Night ANSI palette; foreground/white follow the user's terminal colour.
const PALETTE = {
  black: "#15161e",
  red: "#f7768e",
  green: "#9ece6a",
  yellow: "#e0af68",
  blue: "#7aa2f7",
  magenta: "#bb9af7",
  cyan: "#7dcfff",
  white: "#a9b1d6",
  brightBlack: "#565f89",
  brightRed: "#ff899d",
  brightGreen: "#b9f27c",
  brightYellow: "#ffc777",
  brightBlue: "#8db0ff",
  brightMagenta: "#c7a9ff",
  brightCyan: "#a4daff",
  brightWhite: "#c0caf5",
  selectionBackground: "#7aa2f74d",
};
export function TerminalView({
  id,
  cwd,
  fontSize,
  color,
  active,
  hidden,
  command,
}: {
  id: string;
  command?: string;
  cwd: string;
  fontSize: number;
  color: string;
  active: boolean;
  hidden: boolean;
}) {
  const host = useRef<HTMLDivElement>(null),
    term = useRef<Terminal | undefined>(undefined),
    fit = useRef<FitAddon | undefined>(undefined);
  const initial = useRef({ fontSize, color });
  const [state, setState] = useState<ShellState>("starting");
  const [attempt, setAttempt] = useState(0);
  const [clipboardMessage, setClipboardMessage] = useState("");
  const copySelection = async () => {
    const selected = term.current?.getSelection();
    if (!selected) { setClipboardMessage("Select terminal text first."); return; }
    try { await navigator.clipboard.writeText(selected); setClipboardMessage("Copied to your device clipboard."); }
    catch { setClipboardMessage("Clipboard access was denied by the browser."); }
  };
  const pasteClipboard = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (value) { term.current?.paste(value); setClipboardMessage("Pasted into this terminal."); }
    } catch { setClipboardMessage("Clipboard access was denied by the browser."); }
  };
  useEffect(() => {
    const terminal = new Terminal({
      cursorBlink: true,
      // Output comes from a real PTY (onlcr already applied); curses programs rely on bare \n.
      convertEol: false,
      fontSize: initial.current.fontSize,
      fontFamily: FONT,
      lineHeight: 1.15,
      cursorStyle: "bar",
      allowTransparency: true,
      scrollback: 5000,
      theme: {
        ...PALETTE,
        background: "#00000000",
        foreground: initial.current.color,
        cursor: initial.current.color,
        cursorAccent: "#0b0f19",
      },
    });
    const addon = new FitAddon();
    terminal.loadAddon(addon);
    terminal.open(host.current!);
    term.current = terminal;
    // GPU text rendering is much cheaper than the DOM renderer for busy output.
    // Loaded lazily; if WebGL is unavailable or the context is lost, xterm keeps its DOM renderer.
    let webgl: { dispose: () => void } | undefined;
    void import("@xterm/addon-webgl")
      .then(({ WebglAddon }) => {
        if (term.current !== terminal) return;
        const addon = new WebglAddon();
        addon.onContextLoss(() => addon.dispose());
        terminal.loadAddon(addon);
        webgl = addon;
      })
      .catch(() => undefined);
    fit.current = addon;
    const runtime = LinuxRuntime.getInstance();
    let disposed = false,
      timer: ReturnType<typeof setTimeout>,
      fitFrame = 0;
    const refit = () => {
      if (!host.current?.clientWidth || !host.current?.clientHeight) return;
      if (fitFrame) cancelAnimationFrame(fitFrame);
      fitFrame = requestAnimationFrame(() => {
        fitFrame = 0;
        try {
          addon.fit();
          // Rounding (browser zoom, Windows display scaling, line height) can leave the
          // rows a few pixels taller than the box, which clips the prompt line. Drop rows
          // until the rendered screen fits.
          const box = host.current;
          const screen = terminal.element?.querySelector<HTMLElement>(".xterm-screen");
          if (box && screen) {
            const style = getComputedStyle(box);
            const room = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            const cell = screen.offsetHeight / terminal.rows;
            let rows = terminal.rows;
            while (rows > 2 && rows * cell > room + 0.5) rows--;
            if (rows !== terminal.rows) terminal.resize(terminal.cols, rows);
          }
        } catch {}
      });
    };
    refit();
    // xterm measures one character cell when it opens. If JetBrains Mono is still
    // loading, it measures the fallback font, whose cells are shorter, so it fits one
    // row too many and the last line is cut off. Re-measure once the font is ready.
    const fonts = document.fonts;
    const remeasure = () => {
      if (disposed) return;
      const family = terminal.options.fontFamily ?? FONT;
      // A different string forces xterm to measure the cell again.
      terminal.options.fontFamily = family === FONT ? `${FONT}, monospace` : FONT;
      refit();
    };
    void fonts?.load(`${initial.current.fontSize}px 'JetBrains Mono Variable'`).then(remeasure, () => undefined);
    fonts?.addEventListener?.("loadingdone", remeasure);
    const size = terminal.onResize(({ cols, rows }) => {
      clearTimeout(timer);
      timer = setTimeout(() => runtime.resizeTerminal(id, cols, rows), 120);
    });
    const observer = new ResizeObserver(refit);
    observer.observe(host.current!);
    void runtime.spawnTerminal(
      id,
      terminal,
      (s) => {
        if (!disposed) setState(s);
      },
      cwd,
    );
    return () => {
      disposed = true;
      clearTimeout(timer);
      if (fitFrame) cancelAnimationFrame(fitFrame);
      observer.disconnect();
      fonts?.removeEventListener?.("loadingdone", remeasure);
      size.dispose();
      runtime.closeTerminal(id);
      webgl?.dispose();
      terminal.dispose();
      term.current = undefined;
    };
  }, [id, cwd, attempt]);
  useEffect(() => {
    if (term.current) {
      term.current.options.fontSize = fontSize;
      term.current.options.theme = {
        ...term.current.options.theme,
        foreground: color,
        cursor: color,
        white: color,
        brightWhite: color,
      };
      try {
        fit.current?.fit();
      } catch {}
    }
  }, [fontSize, color]);
  const sentCommand = useRef(false);
  useEffect(() => {
    const terminal = term.current;
    if (state === "running" && command && !sentCommand.current && terminal) {
      // Type the command once bash has printed its prompt (output goes quiet).
      let timer: ReturnType<typeof setTimeout>;
      const send = () => {
        if (sentCommand.current) return;
        sentCommand.current = true;
        quiet.dispose();
        terminal.input(`${command}\r`);
      };
      const quiet = terminal.onWriteParsed(() => {
        clearTimeout(timer);
        timer = setTimeout(send, 250);
      });
      timer = setTimeout(send, 2000);
      return () => {
        clearTimeout(timer);
        quiet.dispose();
      };
    }
    if (state === "failed")
      notify("Terminal failed to start", { tone: "error", body: "See the terminal window for details." });
  }, [state, command]);
  useEffect(() => {
    if (active && !hidden) {
      try {
        fit.current?.fit();
      } catch {}
      LinuxRuntime.getInstance().focusTerminal(id);
    }
  }, [id, active, hidden, state]);
  return (
    <div className="terminal-app">
      <div className="terminal-session-state" role="status">
        <span>{clipboardMessage || (state === "starting"
          ? "Starting shell…"
          : state === "running"
            ? `bash · PTY · ${cwd}`
            : state === "exited"
              ? "Shell exited. Restart to continue."
              : "Shell failed. See the terminal output.")}</span>
        <button title="Copy selected terminal text" aria-label="Copy terminal selection" onClick={() => void copySelection()}><ClipboardCopy size={14} /></button>
        <button title="Paste device clipboard into terminal" aria-label="Paste into terminal" disabled={state !== "running"} onClick={() => void pasteClipboard()}><ClipboardPaste size={14} /></button>
        {(state === "failed" || state === "exited") && (
          <button title="Restart terminal" aria-label="Restart terminal" onClick={() => {
            setClipboardMessage("");
            setState("starting");
            setAttempt((value) => value + 1);
          }}><RotateCcw size={14} /></button>
        )}
      </div>
      <div className="window-content" ref={host} />
    </div>
  );
}

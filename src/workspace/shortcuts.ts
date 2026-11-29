import { useState } from "react";
import { safeLocalStorageGet } from "../idbMedia";

export const SHORTCUTS = [
  {
    id: "terminal",
    label: "New terminal",
    group: "Applications",
    key: "Enter",
  },
  { id: "files", label: "Open Files", group: "Applications", key: "KeyE" },
  { id: "notes", label: "Open Notes", group: "Applications", key: "KeyN" },
  { id: "code", label: "Open Code", group: "Applications", key: "KeyD" },
  { id: "focusLeft", label: "Focus left", group: "Windows", key: "KeyH" },
  { id: "focusDown", label: "Focus down", group: "Windows", key: "KeyJ" },
  { id: "focusUp", label: "Focus up", group: "Windows", key: "KeyK" },
  { id: "focusRight", label: "Focus right", group: "Windows", key: "KeyL" },
  {
    id: "moveLeft",
    label: "Move / swap left",
    group: "Windows",
    key: "KeyH",
    shift: true,
  },
  {
    id: "moveDown",
    label: "Move / swap down",
    group: "Windows",
    key: "KeyJ",
    shift: true,
  },
  {
    id: "moveUp",
    label: "Move / swap up",
    group: "Windows",
    key: "KeyK",
    shift: true,
  },
  {
    id: "moveRight",
    label: "Move / swap right",
    group: "Windows",
    key: "KeyL",
    shift: true,
  },
  {
    id: "toggleTiling",
    label: "Tile / float windows",
    group: "Windows",
    key: "KeyC",
  },
  { id: "maximize", label: "Maximize window", group: "Windows", key: "KeyF" },
  { id: "minimize", label: "Minimize window", group: "Windows", key: "KeyM" },
  { id: "close", label: "Close window", group: "Windows", key: "KeyQ" },
  {
    id: "workspace1",
    label: "Switch to workspace 1",
    group: "Workspaces",
    key: "Digit1",
  },
  {
    id: "workspace2",
    label: "Switch to workspace 2",
    group: "Workspaces",
    key: "Digit2",
  },
  {
    id: "workspace3",
    label: "Switch to workspace 3",
    group: "Workspaces",
    key: "Digit3",
  },
  {
    id: "workspace4",
    label: "Switch to workspace 4",
    group: "Workspaces",
    key: "Digit4",
  },
  {
    id: "sendWorkspace1",
    label: "Move window to workspace 1",
    group: "Workspaces",
    key: "Digit1",
    shift: true,
  },
  {
    id: "sendWorkspace2",
    label: "Move window to workspace 2",
    group: "Workspaces",
    key: "Digit2",
    shift: true,
  },
  {
    id: "sendWorkspace3",
    label: "Move window to workspace 3",
    group: "Workspaces",
    key: "Digit3",
    shift: true,
  },
  {
    id: "sendWorkspace4",
    label: "Move window to workspace 4",
    group: "Workspaces",
    key: "Digit4",
    shift: true,
  },
  {
    id: "launcher",
    label: "Open launcher / command palette",
    group: "Desktop",
    key: "Space",
  },
  {
    id: "overview",
    label: "Workspace overview",
    group: "Desktop",
    key: "Tab",
  },
  {
    id: "shortcutHelp",
    label: "Show shortcut guide",
    group: "Desktop",
    key: "Slash",
  },
] as const;

export type ShortcutId = (typeof SHORTCUTS)[number]["id"];
export type Shortcut = {
  code: string;
  alt: boolean;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
};
export type ShortcutMap = Record<ShortcutId, Shortcut>;
const STORAGE_KEY = "ricedos_shortcuts_v1";
const isMac =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

export const defaultShortcuts = (): ShortcutMap =>
  Object.fromEntries(
    SHORTCUTS.map((item) => [
      item.id,
      {
        code: item.key,
        alt: true,
        ctrl: !isMac,
        meta: false,
        shift: "shift" in item && item.shift === true,
      },
    ]),
  ) as ShortcutMap;

const validShortcut = (value: unknown): value is Shortcut => {
  if (!value || typeof value !== "object") return false;
  const binding = value as Shortcut;
  return (
    typeof binding.code === "string" &&
    /^(Key[A-Z]|Digit[0-9]|Arrow(Left|Right|Up|Down)|Enter|Space|Tab|Slash|Backslash|Bracket(Left|Right)|Semicolon|Quote|Comma|Period|Minus|Equal|Backquote|Backspace|Delete|Home|End|Page(Up|Down)|F([1-9]|1[0-2]))$/.test(
      binding.code,
    ) &&
    typeof binding.alt === "boolean" &&
    typeof binding.ctrl === "boolean" &&
    typeof binding.meta === "boolean" &&
    typeof binding.shift === "boolean" &&
    (binding.alt || binding.ctrl || binding.meta)
  );
};

function loadShortcuts(): ShortcutMap {
  const defaults = defaultShortcuts();
  try {
    const saved = JSON.parse(safeLocalStorageGet(STORAGE_KEY) || "{}");
    if (!saved || typeof saved !== "object") return defaults;
    for (const item of SHORTCUTS) {
      if (validShortcut(saved[item.id])) defaults[item.id] = saved[item.id];
    }
  } catch {
    // Corrupt preferences must not prevent the desktop from opening.
  }
  return defaults;
}

export function useShortcuts() {
  const [bindings, setBindings] = useState<ShortcutMap>(loadShortcuts);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const setBinding = (id: ShortcutId, binding: Shortcut): boolean => {
    if (!validShortcut(binding)) {
      setError(
        "Use a shortcut with Option, Control, or Command and a supported key.",
      );
      setNotice("");
      return false;
    }
    const conflict = SHORTCUTS.find(
      (item) => item.id !== id && sameShortcut(bindings[item.id], binding),
    );
    const next = { ...bindings, [id]: binding };
    if (conflict) next[conflict.id] = bindings[id];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      setError("Browser storage is unavailable. The shortcut was not changed.");
      setNotice("");
      return false;
    }
    setBindings(next);
    setError("");
    setNotice(
      conflict
        ? `Swapped with “${conflict.label}”. Both shortcuts remain unique.`
        : "Shortcut saved on this device.",
    );
    return true;
  };
  const reset = () => {
    const next = defaultShortcuts();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      setError("Browser storage is unavailable. Defaults were not saved.");
      setNotice("");
      return;
    }
    setBindings(next);
    setError("");
    setNotice("Default shortcuts restored.");
  };
  return { bindings, setBinding, reset, error, setError, notice, setNotice };
}

export function sameShortcut(left: Shortcut, right: Shortcut): boolean {
  return (
    left.code === right.code &&
    left.alt === right.alt &&
    left.ctrl === right.ctrl &&
    left.meta === right.meta &&
    left.shift === right.shift
  );
}

export function shortcutFromEvent(
  event: KeyboardEvent | React.KeyboardEvent,
): Shortcut {
  return {
    code: event.code,
    alt: event.altKey,
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    shift: event.shiftKey,
  };
}

export function formatShortcut(binding: Shortcut): string {
  const displayKey: Record<string, string> = {
    ArrowLeft: "←",
    ArrowRight: "→",
    ArrowUp: "↑",
    ArrowDown: "↓",
    Space: "Space",
    Slash: "/",
    Backslash: "\\",
    Enter: "Enter",
    Tab: "Tab",
  };
  const parts = [
    binding.ctrl && (isMac ? "⌃" : "Ctrl"),
    binding.alt && (isMac ? "⌥" : "Alt"),
    binding.shift && (isMac ? "⇧" : "Shift"),
    binding.meta && (isMac ? "⌘" : "Win"),
    displayKey[binding.code] ||
      binding.code.replace(/^Key/, "").replace(/^Digit/, ""),
  ].filter(Boolean);
  return parts.join(isMac ? " " : " + ");
}

export function findShortcut(
  bindings: ShortcutMap,
  event: KeyboardEvent,
): ShortcutId | null {
  const pressed = shortcutFromEvent(event);
  return (
    SHORTCUTS.find((item) => sameShortcut(bindings[item.id], pressed))?.id ||
    null
  );
}

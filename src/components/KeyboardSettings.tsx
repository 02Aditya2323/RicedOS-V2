import { useEffect, useState } from "react";
import { Keyboard, RotateCcw } from "lucide-react";
import {
  formatShortcut,
  SHORTCUTS,
  shortcutFromEvent,
  type ShortcutId,
  useShortcuts,
} from "../workspace/shortcuts";

export function KeyboardSettings({
  model,
}: {
  model: ReturnType<typeof useShortcuts>;
}) {
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const groups = ["Applications", "Windows", "Workspaces", "Desktop"];
  useEffect(() => {
    if (!recording) return;
    const record = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        setRecording(null);
        model.setError("");
        return;
      }
      if (/^(Alt|Control|Meta|Shift)$/.test(event.key)) return;
      if (model.setBinding(recording, shortcutFromEvent(event)))
        setRecording(null);
    };
    // Capture globally: terminal controls may stop bubbling keyboard events.
    window.addEventListener("keydown", record, true);
    return () => window.removeEventListener("keydown", record, true);
  }, [recording, model.setBinding, model.setError]);
  return (
    <div className="settings-section keyboard-settings">
      <div className="section-title-wrap">
        <h3>Keyboard shortcuts</h3>
        <p>
          Click a binding, then press your new combination. If it is already
          assigned, the two shortcuts swap. Press Escape to cancel.
        </p>
      </div>
      <div className="keyboard-hint">
        <Keyboard size={17} />
        <span>
          Use Option on Mac or Ctrl+Alt on Windows/Linux by default. Shortcuts
          use physical keys, even when Option produces a symbol.
        </span>
      </div>
      {model.error && (
        <p className="app-error" role="alert">
          {model.error}
        </p>
      )}
      {model.notice && (
        <p className="keybinding-notice" role="status">
          {model.notice}
        </p>
      )}
      {groups.map((group) => (
        <section className="keybinding-group" key={group}>
          <h4>{group}</h4>
          {SHORTCUTS.filter((item) => item.group === group).map((item) => (
            <div className="keybinding-row" key={item.id}>
              <span>{item.label}</span>
              <button
                className={
                  recording === item.id
                    ? "keybinding-capture recording"
                    : "keybinding-capture"
                }
                onClick={() => {
                  setRecording(item.id);
                  model.setError("");
                  model.setNotice("");
                }}
                aria-label={`Change ${item.label} shortcut`}
                title="Click and press a new combination"
              >
                {recording === item.id
                  ? "Press keys…"
                  : formatShortcut(model.bindings[item.id])}
              </button>
            </div>
          ))}
        </section>
      ))}
      <button
        className="settings-btn-secondary keybinding-reset"
        onClick={() => {
          model.reset();
          setRecording(null);
        }}
      >
        <RotateCcw size={15} /> Restore default shortcuts
      </button>
    </div>
  );
}

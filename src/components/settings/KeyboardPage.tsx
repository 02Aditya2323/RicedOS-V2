import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { formatShortcut, SHORTCUTS, shortcutFromEvent, type ShortcutId, type useShortcuts } from "../../workspace/shortcuts";
import { Button, Group, Message, Page, Row } from "./ui";

export function KeyboardPage({ model }: { model: ReturnType<typeof useShortcuts> }) {
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  useEffect(() => {
    if (!recording) return;
    const record = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") { setRecording(null); model.setError(""); return; }
      if (/^(Alt|Control|Meta|Shift)$/.test(event.key)) return;
      if (model.setBinding(recording, shortcutFromEvent(event))) setRecording(null);
    };
    // Capture globally: terminals may stop keyboard events from bubbling.
    window.addEventListener("keydown", record, true);
    return () => window.removeEventListener("keydown", record, true);
  }, [recording, model.setBinding, model.setError]);
  return (
    <Page title="Keyboard" subtitle="Click a shortcut, then press the new keys. If they are taken, the two shortcuts swap. Escape cancels.">
      <Message text={model.error} tone="error" />
      <Message text={model.notice} tone="success" />
      {["Applications", "Windows", "Workspaces", "Desktop"].map((group) => (
        <Group key={group} title={group}>
          {SHORTCUTS.filter((item) => item.group === group).map((item) => (
            <Row key={item.id} label={item.label}>
              <button
                className={`st-keycap ${recording === item.id ? "recording keybinding-capture recording" : "keybinding-capture"}`}
                onClick={() => { setRecording(item.id); model.setError(""); model.setNotice(""); }}
                aria-label={`Change ${item.label} shortcut`}
              >
                {recording === item.id ? "Press keys…" : formatShortcut(model.bindings[item.id])}
              </button>
            </Row>
          ))}
        </Group>
      ))}
      <Group footer="Defaults use Option on a Mac and Ctrl+Alt elsewhere. Shortcuts follow physical keys, even when Option types a symbol.">
        <Row label="Restore the default shortcuts">
          <Button onClick={() => { model.reset(); setRecording(null); }}><RotateCcw size={13} /> Restore</Button>
        </Row>
      </Group>
    </Page>
  );
}

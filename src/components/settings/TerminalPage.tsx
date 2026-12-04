import { Check } from "lucide-react";
import type { usePersonalization } from "../../workspace/usePersonalization";
import { TERMINAL_COLOR_PRESETS } from "../../workspace/presets";
import { Group, Page, Row, Segmented } from "./ui";

export function TerminalPage({ model, terminals }: { model: ReturnType<typeof usePersonalization>; terminals: number }) {
  const { fontSize, setFontSize, termTextColor, setTermTextColor, accentColor } = model;
  return (
    <Page title="Terminal" subtitle="How bash looks in every terminal window. Changes apply to open terminals immediately.">
      <div className="st-term-preview" style={{ fontSize, color: termTextColor }}>
        <div className="st-term-bar"><i /><i /><i /><span>user@ricedos: ~</span></div>
        <pre>
          <span style={{ color: "#9ece6a" }}>user@ricedos</span>:<span style={{ color: accentColor }}>~</span>$ ls{"\n"}
          <span style={{ color: "#7aa2f7" }}>examples</span>  <span style={{ color: "#7aa2f7" }}>site</span>  README.md  data.db{"\n"}
          <span style={{ color: "#9ece6a" }}>user@ricedos</span>:<span style={{ color: accentColor }}>~</span>$ uname -sr{"\n"}
          Linux 6.8.12{"\n"}
          <span style={{ color: "#9ece6a" }}>user@ricedos</span>:<span style={{ color: accentColor }}>~</span>$ <span className="st-cursor" style={{ background: termTextColor }} />
        </pre>
      </div>

      <Group title="Text">
        <Row label="Font size">
          <Segmented label="Font size" value={fontSize} onChange={setFontSize} options={[11, 12, 13, 14, 16].map((v) => ({ value: v, label: `${v}` }))} />
        </Row>
        <Row label="Text colour" detail={TERMINAL_COLOR_PRESETS.find((p) => p.value === termTextColor)?.name.replace(" (Default)", "") ?? "Custom"}>
          <div className="st-swatches">
            {TERMINAL_COLOR_PRESETS.map((preset) => (
              <button key={preset.value} className={`st-swatch ${termTextColor === preset.value ? "on" : ""}`} style={{ background: preset.value }}
                onClick={() => setTermTextColor(preset.value)} title={preset.name} aria-label={preset.name}>
                {termTextColor === preset.value && <Check size={12} strokeWidth={3} color="#111" />}
              </button>
            ))}
            <label className="st-swatch custom" title="Custom colour">
              <input type="color" value={termTextColor} onChange={(e) => setTermTextColor(e.target.value)} aria-label="Custom text colour" />
            </label>
          </div>
        </Row>
        <Row label="Font" detail="JetBrains Mono, bundled with RicedOS" />
      </Group>

      <Group title="Sessions" footer="Every terminal is a real PTY on the Linux kernel, with job control and resizing. There is no limit on how many you open.">
        <Row label="Open terminals" detail={`${terminals} window${terminals === 1 ? "" : "s"}`} />
        <Row label="Shell" detail="bash 5.0 as user, passwordless sudo" />
      </Group>
    </Page>
  );
}

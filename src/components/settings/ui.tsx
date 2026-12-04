// Building blocks for Settings pages: grouped inset lists of rows, like a native
// settings app. Every page is made of these, so spacing and controls stay consistent.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function Page({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="st-page">
      <header className="st-page-head">
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </header>
      {children}
    </div>
  );
}

export function Group({ title, footer, children, className = "" }: { title?: string; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`st-group ${className}`}>
      {title && <h3 className="st-group-title">{title}</h3>}
      <div className="st-card">{children}</div>
      {footer && <p className="st-group-footer">{footer}</p>}
    </section>
  );
}

export function Row({ label, detail, children, icon: Icon, tint, stacked = false }: {
  label: ReactNode; detail?: ReactNode; children?: ReactNode; icon?: LucideIcon; tint?: string; stacked?: boolean;
}) {
  return (
    <div className={`st-row ${stacked ? "stacked" : ""}`}>
      {Icon && <span className="st-row-icon" style={{ ["--tint" as string]: tint ?? "var(--accent-color)" }}><Icon size={15} /></span>}
      <div className="st-row-text">
        <span className="st-row-label">{label}</span>
        {detail && <span className="st-row-detail">{detail}</span>}
      </div>
      {children !== undefined && <div className="st-row-control">{children}</div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`st-toggle ${checked ? "on" : ""}`} onClick={() => onChange(!checked)}>
      <i />
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; label: string;
}) {
  return (
    <div className="st-segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button type="button" key={String(option.value)} role="radio" aria-checked={value === option.value}
          className={value === option.value ? "on" : ""} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ value, min, max, step, onChange, format, label }: {
  value: number; min: number; max: number; step: number; onChange: (value: number) => void; format: (value: number) => string; label: string;
}) {
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className="st-slider">
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label}
        style={{ ["--fill" as string]: `${percent}%` }} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{format(value)}</output>
    </div>
  );
}

export function Button({ children, onClick, kind = "normal", disabled, type = "button", title }: {
  children: ReactNode; onClick?: () => void; kind?: "normal" | "primary" | "danger"; disabled?: boolean; type?: "button" | "submit"; title?: string;
}) {
  return <button type={type} className={`st-button ${kind}`} onClick={onClick} disabled={disabled} title={title}>{children}</button>;
}

/** A coloured rounded-square icon, as used in the sidebar and page headers. */
export function Badge({ icon: Icon, color, size = 22 }: { icon: LucideIcon; color: string; size?: number }) {
  return (
    <span className="st-badge" style={{ ["--badge" as string]: color, width: size, height: size }}>
      <Icon size={Math.round(size * 0.62)} strokeWidth={2.2} />
    </span>
  );
}

export function Message({ text, tone = "info" }: { text: string; tone?: "info" | "error" | "success" }) {
  if (!text) return null;
  return <p className={`st-message ${tone}`} role={tone === "error" ? "alert" : "status"}>{text}</p>;
}

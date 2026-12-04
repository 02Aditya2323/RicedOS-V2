import { useEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "../AppIcon";
import type { IconName } from "../../workspace/appIcons";
import type { LucideIcon } from "lucide-react";
import { Search, CornerDownLeft } from "lucide-react";

export interface LauncherItem {
  id: string;
  title: string;
  subtitle?: string;
  group: string;
  icon: LucideIcon;
  /** Colour app icon, shown instead of the glyph for applications. */
  art?: IconName;
  tint?: string;
  keywords?: string;
  hint?: string;
  run: () => void;
}

/** Subsequence match with bonuses for word starts and contiguous runs; 0 = no match. */
function score(query: string, text: string) {
  if (!query) return 1;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct * 2 + (direct === 0 || /\W/.test(t[direct - 1]) ? 200 : 0);
  let ti = 0,
    total = 0,
    run = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    run = found === ti ? run + 1 : 0;
    total += 10 + run * 5 + (found === 0 || /\W/.test(t[found - 1]) ? 15 : 0);
    ti = found + 1;
  }
  return total;
}

export function Launcher({
  items,
  dynamic,
  onClose,
}: {
  items: LauncherItem[];
  /** Extra items generated from the typed query, such as "run this command". */
  dynamic: (query: string) => LauncherItem[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const trimmed = query.trim();
  const commandMode = trimmed.startsWith(">");

  const results = useMemo(() => {
    const extra = trimmed ? dynamic(trimmed) : [];
    if (commandMode) return extra;
    const ranked = items
      .map((item) => ({
        item,
        s: Math.max(
          score(trimmed, item.title) * 1.5,
          score(trimmed, `${item.subtitle ?? ""} ${item.keywords ?? ""} ${item.group}`),
        ),
      }))
      .filter((r) => r.s > 0)
      .sort((a, b) => (trimmed ? b.s - a.s : 0))
      .map((r) => r.item);
    return trimmed ? [...ranked.slice(0, 40), ...extra] : ranked;
  }, [items, dynamic, trimmed, commandMode]);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = (item?: LauncherItem) => {
    if (!item) return;
    onClose();
    // Let the palette unmount before the action moves focus elsewhere.
    requestAnimationFrame(() => item.run());
  };

  let lastGroup = "";
  return (
    <div className="launcher-backdrop" onPointerDown={onClose}>
      <div
        className="launcher"
        role="dialog"
        aria-modal="true"
        aria-label="Launcher"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="launcher-search">
          <Search size={18} />
          <input
            autoFocus
            value={query}
            placeholder="Search apps and actions, > to run a command, / to open a path"
            aria-label="Search"
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
                e.preventDefault();
                setIndex((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(results[index]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="launcher-results" ref={list} role="listbox">
          {results.length === 0 && (
            <div className="launcher-empty">No matches. Try “&gt; ls -la” to run a command.</div>
          )}
          {results.map((item, i) => {
            const header = !trimmed && item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={item.id}>
                {header && <div className="launcher-group">{header}</div>}
                <button
                  data-index={i}
                  role="option"
                  aria-selected={i === index}
                  className={`launcher-row ${i === index ? "selected" : ""}`}
                  onPointerMove={() => i !== index && setIndex(i)}
                  onClick={() => run(item)}
                >
                  {item.art ? (
                    <AppIcon name={item.art} size={34} className="launcher-art" />
                  ) : (
                    <span className="launcher-icon" style={{ ["--tint" as string]: item.tint ?? "var(--accent-color)" }}>
                      <Icon size={17} />
                    </span>
                  )}
                  <span className="launcher-text">
                    <strong>{item.title}</strong>
                    {item.subtitle && <small>{item.subtitle}</small>}
                  </span>
                  {trimmed && !commandMode && <span className="launcher-tag">{item.group}</span>}
                  {item.hint && <kbd className="launcher-hint">{item.hint}</kbd>}
                  {i === index && <CornerDownLeft size={14} className="launcher-enter" />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="launcher-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>&gt;</kbd> shell command</span>
        </div>
      </div>
    </div>
  );
}

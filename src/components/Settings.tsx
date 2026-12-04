import { useMemo, useState } from "react";
import { Cpu, HardDrive, Image, Keyboard, Palette, Search, SquareTerminal, UserRound, Wifi, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { WindowItem } from "../workspace/useDesktop";
import type { SettingsTab, usePersonalization } from "../workspace/usePersonalization";
import type { useShortcuts } from "../workspace/shortcuts";
import { Badge } from "./settings/ui";
import { AppearancePage } from "./settings/AppearancePage";
import { WallpaperPage } from "./settings/WallpaperPage";
import { TerminalPage } from "./settings/TerminalPage";
import { KeyboardPage } from "./settings/KeyboardPage";
import { NetworkPage } from "./settings/NetworkPage";
import { StoragePage } from "./settings/StoragePage";
import { AboutPage } from "./settings/AboutPage";
import { AccountPage } from "./settings/AccountPage";
import "../styles/settings.css";

const SECTIONS: { id: SettingsTab; label: string; icon: LucideIcon; color: string; keywords: string; group: number }[] = [
  { id: "appearance", label: "Appearance", icon: Palette, color: "#a78bfa", keywords: "theme rice accent colour color blur glass opacity graphics performance", group: 0 },
  { id: "wallpaper", label: "Wallpaper", icon: Image, color: "#38bdf8", keywords: "background video image gradient music sound volume", group: 0 },
  { id: "terminal", label: "Terminal", icon: SquareTerminal, color: "#4b5563", keywords: "font size text colour shell", group: 0 },
  { id: "keyboard", label: "Keyboard", icon: Keyboard, color: "#8b93a7", keywords: "shortcuts keybindings hotkeys", group: 0 },
  { id: "network", label: "Network", icon: Wifi, color: "#3b82f6", keywords: "internet relay wisp fetch offline dns apt", group: 1 },
  { id: "storage", label: "Storage", icon: HardDrive, color: "#64748b", keywords: "save journal backup snapshot export import machine reset indexeddb", group: 1 },
  { id: "about", label: "About", icon: Cpu, color: "#22a06b", keywords: "machine kernel memory ram cpu version rescue console serial", group: 1 },
  { id: "account", label: "Account", icon: UserRound, color: "#f59e0b", keywords: "password lock profile user", group: 2 },
];

export function Settings({
  model,
  windows,
  shortcuts,
  username,
  onLock,
}: {
  model: ReturnType<typeof usePersonalization>;
  windows: WindowItem[];
  shortcuts: ReturnType<typeof useShortcuts>;
  username: string;
  onLock: () => void;
}) {
  const { showSettings, setShowSettings, settingsTab, setSettingsTab } = model;
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? SECTIONS.filter((s) => `${s.label} ${s.keywords}`.toLowerCase().includes(q)) : SECTIONS;
  }, [query]);
  if (!showSettings) return null;
  // Older builds stored a combined "system" tab.
  const tab: SettingsTab = SECTIONS.some((s) => s.id === settingsTab) ? settingsTab : "about";
  const current = SECTIONS.find((s) => s.id === tab)!;
  const close = () => setShowSettings(false);

  return (
    <div className="settings-modal-backdrop st-backdrop" onClick={close}>
      <div className="st-window" role="dialog" aria-modal="true" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <aside className="st-sidebar">
          <div className="st-sidebar-top">
            <button className="st-close" onClick={close} aria-label="Close settings" title="Close (Esc)"><X size={12} strokeWidth={3} /></button>
          </div>
          <label className="st-search">
            <Search size={13} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search settings"
              onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { setSettingsTab(shown[0].id); } }} />
          </label>
          <button className={`st-user ${tab === "account" ? "on" : ""}`} onClick={() => setSettingsTab("account")}>
            <span className="st-avatar">{username.slice(0, 1).toUpperCase() || "U"}</span>
            <span><strong>{username}</strong><small>Local profile</small></span>
          </button>
          <nav className="st-nav" aria-label="Settings sections">
            {shown.filter((s) => s.id !== "account").map((section, i, list) => (
              <div key={section.id}>
                {i > 0 && list[i - 1].group !== section.group && <hr />}
                <button className={tab === section.id ? "on" : ""} onClick={() => setSettingsTab(section.id)} aria-current={tab === section.id ? "page" : undefined}>
                  <Badge icon={section.icon} color={section.color} />
                  <span>{section.label}</span>
                </button>
              </div>
            ))}
            {!shown.length && <p className="st-nav-empty">No settings match “{query}”.</p>}
          </nav>
        </aside>
        <main className="st-content" aria-label={current.label}>
          {tab === "appearance" && <AppearancePage model={model} />}
          {tab === "wallpaper" && <WallpaperPage model={model} />}
          {tab === "terminal" && <TerminalPage model={model} terminals={windows.filter((w) => w.kind === "terminal").length} />}
          {tab === "keyboard" && <KeyboardPage model={shortcuts} />}
          {tab === "network" && <NetworkPage />}
          {tab === "storage" && <StoragePage />}
          {tab === "about" && <AboutPage terminals={windows.filter((w) => w.kind === "terminal").length} />}
          {tab === "account" && <AccountPage username={username} onLock={onLock} />}
        </main>
      </div>
    </div>
  );
}

import type { LucideIcon } from "lucide-react";
import { Activity, Code2, Database, FileImage, FolderOpen, Globe, NotebookPen, ShoppingBag, SquareTerminal } from "lucide-react";
import type { AppKind } from "./useDesktop";
import type { IconName } from "./appIcons";

export interface AppInfo {
  kind: AppKind;
  label: string;
  description: string;
  /** Monochrome glyph for menus, title bars and other small places. */
  icon: LucideIcon;
  /** Colour icon from the RicedOS icon set, for the dock, desktop and launcher. */
  art: IconName;
  /** Accent used for focus rings, overview thumbnails and launcher rows. */
  tint: string;
}

export const APPS: Record<AppKind, AppInfo> = {
  terminal: { kind: "terminal", label: "Terminal", description: "Bash shells on the real Linux kernel", icon: SquareTerminal, art: "terminal", tint: "#a6e3a1" },
  files: { kind: "files", label: "Files", description: "Browse, upload and manage your Linux files", icon: FolderOpen, art: "files", tint: "#82aaff" },
  code: { kind: "code", label: "Code", description: "Editor with explorer, tabs and source control", icon: Code2, art: "code", tint: "#ab9cff" },
  editor: { kind: "editor", label: "Notes", description: "Quick text notes saved in your home folder", icon: NotebookPen, art: "notes", tint: "#f6c96b" },
  monitor: { kind: "monitor", label: "System Monitor", description: "Processes, memory and live activity", icon: Activity, art: "monitor", tint: "#ff9e8a" },
  preview: { kind: "preview", label: "Web Preview", description: "View web servers running in Linux", icon: Globe, art: "preview", tint: "#6fdccb" },
  viewer: { kind: "viewer", label: "Viewer", description: "Images, video, audio, PDF and Markdown", icon: FileImage, art: "viewer", tint: "#f49ac0" },
  software: { kind: "software", label: "Software", description: "Install Debian packages with one click", icon: ShoppingBag, art: "software", tint: "#ffb366" },
  database: { kind: "database", label: "SQLite Studio", description: "Browse and query SQLite databases (WebAssembly)", icon: Database, art: "database", tint: "#8fd48a" },
};

/** Apps pinned to the dock and the desktop, in order. Viewer opens from Files. */
export const DOCK_APPS: AppKind[] = ["terminal", "files", "code", "editor", "monitor", "preview", "software", "database"];

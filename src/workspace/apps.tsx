import type { LucideIcon } from "lucide-react";
import {
  SquareTerminal,
  FolderOpen,
  NotebookPen,
  Code2,
  Activity,
} from "lucide-react";
import type { AppKind } from "./useDesktop";

export interface AppInfo {
  kind: AppKind;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Tint used for the dock tile, launcher row and overview thumbnails. */
  tint: string;
}

export const APPS: Record<AppKind, AppInfo> = {
  terminal: {
    kind: "terminal",
    label: "Terminal",
    description: "Bash shell in the shared Linux workspace",
    icon: SquareTerminal,
    tint: "#7aa2f7",
  },
  files: {
    kind: "files",
    label: "Files",
    description: "Browse, upload and manage your Linux files",
    icon: FolderOpen,
    tint: "#7dcfff",
  },
  code: {
    kind: "code",
    label: "Code",
    description: "Editor with explorer, tabs and source control",
    icon: Code2,
    tint: "#73daca",
  },
  editor: {
    kind: "editor",
    label: "Notes",
    description: "Quick text notes saved in your home folder",
    icon: NotebookPen,
    tint: "#9ece6a",
  },
  monitor: {
    kind: "monitor",
    label: "System Monitor",
    description: "Guest processes and live activity",
    icon: Activity,
    tint: "#e0af68",
  },
};

export const DOCK_APPS: AppKind[] = ["terminal", "files", "code", "editor", "monitor"];

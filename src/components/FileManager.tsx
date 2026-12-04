import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from "react";
import {
  ArrowDownUp, ChevronLeft, ChevronRight, Clock3, Code2, Columns3, Cpu, Download, Eye, FileText, Film, FolderSearch,
  HardDrive, House, Image as ImageIcon, LayoutGrid, List, Monitor, MoreHorizontal, Music, PanelRight, Pin, Search, Settings2, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { LinuxRuntime, type FileEntry } from "../LinuxRuntime";
import { saveBlob } from "../workspace/download";
import { safeLocalStorageGet, safeLocalStorageSet } from "../idbMedia";
import { FileIcon, formatDate, formatSize, IMAGE, kindLabel } from "./files/FileIcon";
import { QuickLook } from "./files/QuickLook";
import "../styles/files.css";

type View = "grid" | "list" | "columns";
type SortKey = "name" | "modified" | "size" | "kind";
type Dialog = { kind: "folder" | "file" | "rename" | "delete" | "info"; name: string; path: string; entry?: FileEntry };
type MenuItem = { label: string; run: () => void; hint?: string; danger?: boolean; disabled?: boolean; checked?: boolean } | "-";

const HOME = "/home/user";
const joinPath = (dir: string, name: string) => `${dir === "/" ? "" : dir}/${name}`;
const parentOf = (path: string) => (path === "/" ? "/" : path.slice(0, path.lastIndexOf("/")) || "/");
const baseName = (path: string) => (path === "/" ? "RicedOS" : path.split("/").pop() || path);
function validName(name: string) {
  if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\0")) throw new Error("Use a name without slashes.");
  return name;
}
const FAVORITE_NAMES: Record<string, LucideIcon> = {
  desktop: Monitor, documents: FileText, downloads: Download, pictures: ImageIcon, music: Music, videos: Film, projects: Code2, code: Code2, site: FolderSearch,
};
const LOCATIONS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: "/", label: "RicedOS", icon: HardDrive },
  { path: "/tmp", label: "Temporary", icon: Clock3 },
  { path: "/etc", label: "System settings", icon: Settings2 },
  { path: "/proc", label: "Kernel (live)", icon: Cpu },
];
const DRAG_TYPE = "text/x-ricedos-path";

function readJSON<T>(key: string, fallback: T): T {
  try { return JSON.parse(safeLocalStorageGet(key) || "") as T; } catch { return fallback; }
}

/** Finder-style file manager over the Linux root the desktop shares with the kernel. */
export function FileManager({ initialPath, hidden, active, onTerminal, onCode, onEdit, onEditCode }: {
  initialPath: string;
  hidden: boolean;
  active: boolean;
  onTerminal: (path: string) => void;
  onCode: (path: string) => void;
  onEdit: (path: string) => void;
  onEditCode?: (path: string) => void;
}) {
  const runtime = LinuxRuntime.getInstance();
  const [history, setHistory] = useState([initialPath]);
  const [index, setIndex] = useState(0);
  const path = history[index];
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => { const v = safeLocalStorageGet("weblinux_files_view"); return v === "list" || v === "details" ? "list" : v === "columns" ? "columns" : "grid"; });
  const [showHidden, setShowHidden] = useState(() => safeLocalStorageGet("weblinux_files_hidden") === "true");
  const [pane, setPane] = useState(() => safeLocalStorageGet("weblinux_files_pane") === "true");
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "name", descending: false });
  const [pins, setPins] = useState<string[]>(() => readJSON<string[]>("weblinux_file_bookmarks", []).filter((p) => typeof p === "string" && p.startsWith("/")));
  const [clipboard, setClipboard] = useState<{ path: string; name: string; cut: boolean } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [quickLook, setQuickLook] = useState(false);
  const [dropTarget, setDropTarget] = useState("");
  const [homeFolders, setHomeFolders] = useState<FileEntry[]>([]);
  const [columns, setColumns] = useState<Record<string, FileEntry[]>>({});
  const host = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);

  // ---- Listing --------------------------------------------------------------------------
  const refresh = useCallback(async (quiet = false) => {
    const id = ++generation.current;
    if (!quiet) setLoading(true);
    try {
      const list = await runtime.listDirectory(path, true);
      if (id !== generation.current) return;
      setEntries(list);
      setColumns((c) => ({ ...c, [path]: list }));
      if (!quiet) setError("");
    } catch (e) {
      if (id === generation.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === generation.current) setLoading(false);
    }
  }, [path, runtime]);
  useEffect(() => {
    setSelected("");
    setSearch("");
    setMenu(null);
    setQuickLook(false);
    const cached = runtime.peekDirectory(path);
    setEntries(cached ?? []);
    void refresh(!!cached);
  }, [path, refresh]);
  // Every visible Files window follows changes, including ones Linux makes itself.
  useEffect(() => {
    if (hidden) return;
    const changed = (event: Event) => {
      const paths: string[] = event instanceof CustomEvent && Array.isArray(event.detail?.paths) ? event.detail.paths : [];
      if (!paths.length || paths.some((p) => p === path || parentOf(p) === path)) void refresh(true);
      if (paths.some((p) => parentOf(p) === HOME)) void runtime.listDirectory(HOME).then((l) => setHomeFolders(l.filter((e) => e.directory)), () => undefined);
    };
    runtime.addEventListener("files", changed);
    return () => runtime.removeEventListener("files", changed);
  }, [hidden, path, refresh, runtime]);
  useEffect(() => { if (!hidden && active) void refresh(true); }, [hidden, active, refresh]);
  useEffect(() => { void runtime.listDirectory(HOME).then((l) => setHomeFolders(l.filter((e) => e.directory)), () => undefined); }, [runtime]);
  useEffect(() => { safeLocalStorageSet("weblinux_file_bookmarks", JSON.stringify(pins)); }, [pins]);
  useEffect(() => {
    safeLocalStorageSet("weblinux_files_hidden", String(showHidden));
    safeLocalStorageSet("weblinux_files_view", view);
    safeLocalStorageSet("weblinux_files_pane", String(pane));
  }, [showHidden, view, pane]);

  // Column view lists every folder from Home (or /) down to the current one.
  const columnPaths = useMemo(() => {
    const base = path === HOME || path.startsWith(`${HOME}/`) ? HOME : "/";
    const rest = path.slice(base === "/" ? 1 : base.length + 1).split("/").filter(Boolean);
    const list = [base];
    for (const part of rest) list.push(joinPath(list[list.length - 1], part));
    return list;
  }, [path]);
  useEffect(() => {
    if (view !== "columns") return;
    for (const dir of columnPaths.slice(0, -1)) {
      if (columns[dir]) continue;
      void runtime.listDirectory(dir).then((list) => setColumns((c) => ({ ...c, [dir]: list })), () => undefined);
    }
  }, [view, columnPaths]);
  useEffect(() => { if (view === "columns" && body.current) body.current.scrollLeft = body.current.scrollWidth; }, [view, columnPaths.length, selected]);

  const order = useCallback((list: FileEntry[]) => list
    .filter((e) => (showHidden || !e.name.startsWith(".")) && (!search || e.name.toLowerCase().includes(search.toLowerCase())))
    .sort((a, b) => {
      if (a.directory !== b.directory) return a.directory ? -1 : 1;
      const value = sort.key === "name" ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
        : sort.key === "kind" ? kindLabel(a).localeCompare(kindLabel(b)) || a.name.localeCompare(b.name)
          : (a[sort.key] - b[sort.key]) || a.name.localeCompare(b.name);
      return sort.descending ? -value : value;
    }), [showHidden, search, sort]);
  const visible = useMemo(() => order(entries), [entries, order]);
  const item = visible.find((e) => e.path === selected);

  // ---- Actions ------------------------------------------------------------------------------
  const navigate = (next: string) => {
    if (next === path) return;
    setHistory((h) => [...h.slice(0, index + 1), next]);
    setIndex((i) => i + 1);
  };
  const open = (entry: FileEntry) => (entry.directory ? navigate(entry.path) : onEdit(entry.path));
  const act = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    setMenu(null);
    try { await job(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const upload = (files: FileList | null, target = path) => {
    if (!files?.length) return;
    void act(async () => { for (const file of Array.from(files)) await runtime.upload(joinPath(target, validName(file.name)), file); });
  };
  const download = (entry: FileEntry) => void act(async () => {
    if (entry.directory) saveBlob(await runtime.archiveDirectory(entry.path), `${entry.name}-${new Date().toISOString().slice(0, 10)}.tar.gz`);
    else saveBlob(await runtime.download(entry.path), entry.name);
  });
  const uniqueName = (dir: string, name: string, existing: FileEntry[]) => {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
    let candidate = name, n = 1;
    while (existing.some((e) => e.path === joinPath(dir, candidate))) candidate = `${stem} copy${n++ === 1 ? "" : ` ${n - 1}`}${ext}`;
    return joinPath(dir, candidate);
  };
  const paste = () => {
    if (!clipboard || busy) return;
    const source = clipboard;
    void act(async () => {
      if (source.cut) {
        if (parentOf(source.path) !== path) await runtime.rename(source.path, joinPath(path, source.name));
        setClipboard(null);
      } else await runtime.copy(source.path, uniqueName(path, source.name, entries));
    });
  };
  const duplicate = (entry: FileEntry) => void act(() => runtime.copy(entry.path, uniqueName(parentOf(entry.path), entry.name, entries)));
  const moveInto = (source: string, folder: string) => {
    if (!source || source === folder || folder.startsWith(`${source}/`) || parentOf(source) === folder) return;
    void act(() => runtime.rename(source, joinPath(folder, baseName(source))));
  };
  const togglePin = (target: string) => setPins((list) => (list.includes(target) ? list.filter((p) => p !== target) : [...list, target]));
  const submit = () => {
    if (!dialog) return;
    void act(async () => {
      if (dialog.kind === "delete") await runtime.remove(dialog.path);
      else if (dialog.kind === "rename") await runtime.rename(dialog.path, joinPath(parentOf(dialog.path), validName(dialog.name)));
      else if (dialog.kind === "folder") await runtime.createDirectory(joinPath(path, validName(dialog.name)));
      else if (dialog.kind === "file") await runtime.createFile(joinPath(path, validName(dialog.name)));
      setDialog(null);
    });
  };

  // ---- Menus ----------------------------------------------------------------------------------
  const showMenu = (event: ReactMouseEvent, items: MenuItem[]) => {
    event.preventDefault();
    event.stopPropagation();
    const bounds = host.current!.getBoundingClientRect();
    const height = items.length * 28 + 12;
    setMenu({ x: Math.min(event.clientX - bounds.left, bounds.width - 220), y: Math.max(4, Math.min(event.clientY - bounds.top, bounds.height - height - 4)), items });
  };
  const itemMenu = (entry: FileEntry): MenuItem[] => [
    { label: "Open", run: () => open(entry) },
    ...(entry.directory
      ? [{ label: "Open in Terminal", run: () => onTerminal(entry.path) }, { label: "Open in Code", run: () => onCode(entry.path) }]
      : [{ label: "Open in Code", run: () => (onEditCode ?? onEdit)(entry.path) }]),
    "-",
    { label: "Quick Look", hint: "Space", run: () => { setSelected(entry.path); setQuickLook(true); } },
    { label: "Get Info", hint: "⌘I", run: () => setDialog({ kind: "info", name: entry.name, path: entry.path, entry }) },
    { label: "Rename…", hint: "F2", run: () => setDialog({ kind: "rename", name: entry.name, path: entry.path }) },
    { label: "Duplicate", run: () => duplicate(entry) },
    "-",
    { label: "Copy", hint: "⌘C", run: () => setClipboard({ path: entry.path, name: entry.name, cut: false }) },
    { label: "Cut", hint: "⌘X", run: () => setClipboard({ path: entry.path, name: entry.name, cut: true }) },
    { label: entry.directory ? "Download as .tar.gz" : "Download", run: () => download(entry), disabled: entry.directory && !entry.path.startsWith(`${HOME}/`) },
    ...(entry.directory ? [{ label: pins.includes(entry.path) ? "Unpin from sidebar" : "Pin to sidebar", run: () => togglePin(entry.path) }] : []),
    "-",
    { label: "Delete…", hint: "⌘⌫", danger: true, run: () => setDialog({ kind: "delete", name: entry.name, path: entry.path }) },
  ];
  const folderMenu = (): MenuItem[] => [
    { label: "New Folder", hint: "⇧⌘N", run: () => setDialog({ kind: "folder", name: "untitled folder", path }) },
    { label: "New File", run: () => setDialog({ kind: "file", name: "untitled.txt", path }) },
    { label: "Upload from this computer…", run: () => uploadInput.current?.click() },
    { label: clipboard ? `Paste “${clipboard.name}”` : "Paste", hint: "⌘V", disabled: !clipboard, run: paste },
    "-",
    { label: "Open in Terminal", run: () => onTerminal(path) },
    { label: "Open in Code", run: () => onCode(path) },
    { label: pins.includes(path) ? "Unpin from sidebar" : "Pin to sidebar", run: () => togglePin(path) },
    ...(path === HOME || path.startsWith(`${HOME}/`) ? [{ label: "Download folder as .tar.gz", run: () => void act(async () => saveBlob(await runtime.archiveDirectory(path), `${baseName(path)}-${new Date().toISOString().slice(0, 10)}.tar.gz`)) }] : []),
    "-",
    { label: "Show hidden files", hint: "⌘H", checked: showHidden, run: () => setShowHidden((v) => !v) },
    { label: "Refresh", run: () => void refresh() },
  ];
  const sortMenu = (): MenuItem[] => [
    ...(["name", "kind", "modified", "size"] as SortKey[]).map((key) => ({
      label: { name: "Name", kind: "Kind", modified: "Date Modified", size: "Size" }[key], checked: sort.key === key,
      run: () => setSort((s) => ({ key, descending: s.key === key ? !s.descending : key === "modified" || key === "size" })),
    })),
    "-",
    { label: "Ascending", checked: !sort.descending, run: () => setSort((s) => ({ ...s, descending: false })) },
    { label: "Descending", checked: sort.descending, run: () => setSort((s) => ({ ...s, descending: true })) },
  ];

  // ---- Keyboard ---------------------------------------------------------------------------------
  const gridColumns = () => {
    const width = body.current?.clientWidth ?? 600;
    return Math.max(1, Math.floor((width - 24) / 104));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const typing = (e.target as HTMLElement).closest("input,textarea");
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "l") { e.preventDefault(); setEditingPath(path); return; }
    if (mod && key === "f") { e.preventDefault(); searchInput.current?.focus(); return; }
    if (mod && key === "h") { e.preventDefault(); setShowHidden((v) => !v); return; }
    if (e.key === "Escape") { setMenu(null); setDialog(null); setQuickLook(false); setEditingPath(null); return; }
    if (typing || dialog) return;
    const idx = visible.findIndex((v) => v.path === selected);
    const pick = (i: number) => { const next = visible[Math.max(0, Math.min(visible.length - 1, i))]; if (next) { setSelected(next.path); document.getElementById(`fx-${next.path}`)?.scrollIntoView({ block: "nearest" }); } };
    if (mod && e.key === "ArrowUp") { e.preventDefault(); navigate(parentOf(path)); return; }
    if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); navigate(parentOf(path)); return; }
    if (mod && e.key === "ArrowDown" && item) { e.preventDefault(); open(item); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); pick(idx < 0 ? 0 : idx + (view === "grid" ? gridColumns() : 1)); return; }
    if (e.key === "ArrowUp") { e.preventDefault(); pick(idx < 0 ? 0 : idx - (view === "grid" ? gridColumns() : 1)); return; }
    if (e.key === "ArrowRight") { e.preventDefault(); if (view === "columns" && item?.directory) navigate(item.path); else pick(idx + 1); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); if (view === "columns") { const up = parentOf(path); if (columnPaths.length > 1) { navigate(up); setSelected(path); } } else pick(idx - 1); return; }
    if (e.key === " ") { e.preventDefault(); if (item) setQuickLook((q) => !q); return; }
    if (e.key === "Enter" && item) { e.preventDefault(); open(item); return; }
    if (e.key === "F2" && item) { e.preventDefault(); setDialog({ kind: "rename", name: item.name, path: item.path }); return; }
    if ((e.key === "Delete" || (mod && e.key === "Backspace")) && item) { e.preventDefault(); setDialog({ kind: "delete", name: item.name, path: item.path }); return; }
    if (mod && key === "i" && item) { e.preventDefault(); setDialog({ kind: "info", name: item.name, path: item.path, entry: item }); return; }
    if (mod && key === "c" && item) { e.preventDefault(); setClipboard({ path: item.path, name: item.name, cut: false }); return; }
    if (mod && key === "x" && item) { e.preventDefault(); setClipboard({ path: item.path, name: item.name, cut: true }); return; }
    if (mod && key === "v" && clipboard) { e.preventDefault(); paste(); return; }
    if (mod && e.shiftKey && key === "n") { e.preventDefault(); setDialog({ kind: "folder", name: "untitled folder", path }); }
  };

  // ---- Drag and drop ------------------------------------------------------------------------------
  const dragProps = (entry: FileEntry) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => { e.dataTransfer.setData(DRAG_TYPE, entry.path); e.dataTransfer.effectAllowed = "move"; },
    ...(entry.directory ? dropProps(entry.path) : {}),
  });
  const dropProps = (folder: string) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE) || e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); setDropTarget(folder); } },
    onDragLeave: () => setDropTarget((t) => (t === folder ? "" : t)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDropTarget("");
      const source = e.dataTransfer.getData(DRAG_TYPE);
      if (source) moveInto(source, folder);
      else upload(e.dataTransfer.files, folder);
    },
  });

  // ---- Rendering ------------------------------------------------------------------------------------
  const favorites = [
    { path: HOME, label: "Home", icon: House },
    ...homeFolders.filter((f) => FAVORITE_NAMES[f.name.toLowerCase()]).map((f) => ({ path: f.path, label: f.name, icon: FAVORITE_NAMES[f.name.toLowerCase()] })),
  ];
  const sideItem = (target: string, label: string, Icon: LucideIcon, removable = false) => (
    <div key={target} className={`fx-side-item ${path === target ? "on" : ""} ${dropTarget === target ? "drop" : ""}`} {...dropProps(target)}>
      <button onClick={() => navigate(target)} title={target}><Icon size={15} /><span>{label}</span></button>
      {removable && <button className="fx-unpin" onClick={() => togglePin(target)} aria-label={`Unpin ${label}`} title="Unpin"><X size={11} /></button>}
    </div>
  );
  const tileClass = (entry: FileEntry) => `${selected === entry.path ? "selected" : ""} ${clipboard?.cut && clipboard.path === entry.path ? "cut" : ""} ${dropTarget === entry.path ? "drop" : ""}`;
  const select = (entry: FileEntry) => (e: ReactMouseEvent) => { e.stopPropagation(); setSelected(entry.path); setMenu(null); };
  const crumbs = path === "/" ? ["/"] : ["/", ...path.split("/").filter(Boolean).map((_, i, parts) => `/${parts.slice(0, i + 1).join("/")}`)];
  const folderCount = visible.filter((e) => e.directory).length;
  const paneEntry: FileEntry | undefined = item ?? undefined;

  return (
    <div ref={host} className="files-app fx" onKeyDown={onKey} onClick={() => setMenu(null)}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files); }}>
      <aside className="fx-sidebar" aria-label="Places">
        <h6>Favorites</h6>
        {favorites.map((f) => sideItem(f.path, f.label, f.icon))}
        {pins.length > 0 && <h6>Pinned</h6>}
        {pins.map((p) => sideItem(p, baseName(p), Pin, true))}
        <h6>Locations</h6>
        {LOCATIONS.map((l) => sideItem(l.path, l.label, l.icon))}
      </aside>

      <div className="fx-main">
        <header className="fx-toolbar">
          <div className="fx-nav">
            <button disabled={!index} onClick={() => setIndex((i) => i - 1)} aria-label="Back" title="Back (⌘[)"><ChevronLeft size={18} /></button>
            <button disabled={index === history.length - 1} onClick={() => setIndex((i) => i + 1)} aria-label="Forward" title="Forward"><ChevronRight size={18} /></button>
          </div>
          {editingPath !== null ? (
            <form className="fx-goto" onSubmit={(e) => { e.preventDefault(); const target = editingPath.trim().replace(/^~/, HOME); if (target.startsWith("/")) { navigate(target.replace(/\/+$/, "") || "/"); setEditingPath(null); } else setError("Enter a path starting with / or ~"); }}>
              <input autoFocus value={editingPath} onChange={(e) => setEditingPath(e.target.value)} onBlur={() => setEditingPath(null)} aria-label="Go to folder" spellCheck={false} />
            </form>
          ) : (
            <button className="fx-title" onClick={() => setEditingPath(path)} title="Go to folder (⌘L)">
              <strong>{baseName(path)}</strong>
            </button>
          )}
          <div className="fx-tools">
            <div className="fx-segmented" role="radiogroup" aria-label="View">
              {([["grid", LayoutGrid, "Icons"], ["list", List, "List"], ["columns", Columns3, "Columns"]] as const).map(([id, Icon, label]) => (
                <button key={id} role="radio" aria-checked={view === id} className={view === id ? "on" : ""} onClick={() => setView(id)} aria-label={`${label} view`} title={`${label} view`}><Icon size={15} /></button>
              ))}
            </div>
            <button className="fx-tool" onClick={(e) => showMenu(e, sortMenu())} aria-label="Sort" title="Sort by"><ArrowDownUp size={15} /></button>
            <button className="fx-tool" onClick={(e) => showMenu(e, item ? itemMenu(item) : folderMenu())} aria-label="Actions" title="Actions"><MoreHorizontal size={16} /></button>
            <button className={`fx-tool ${pane ? "on" : ""}`} onClick={() => setPane((p) => !p)} aria-label="Preview pane" title="Show preview"><PanelRight size={15} /></button>
            <label className="fx-search">
              <Search size={13} />
              <input ref={searchInput} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Find in folder" spellCheck={false} />
              {search && <button onClick={() => setSearch("")} aria-label="Clear search"><X size={11} /></button>}
            </label>
          </div>
        </header>
        <input ref={uploadInput} type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
        {error && <div className="fx-error" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss"><X size={12} /></button></div>}

        <div className="fx-body">
          <div ref={body} className={`fx-view fx-${view}`} tabIndex={0}
            onClick={() => { if (view !== "columns") setSelected(""); }}
            onContextMenu={(e) => showMenu(e, folderMenu())} {...(view !== "columns" ? dropProps(path) : {})}>
            {view === "grid" && visible.map((entry) => (
              <button key={entry.path} id={`fx-${entry.path}`} className={`fx-tile ${tileClass(entry)}`} onClick={select(entry)} onDoubleClick={() => open(entry)}
                onContextMenu={(e) => { setSelected(entry.path); showMenu(e, itemMenu(entry)); }} title={entry.name} {...dragProps(entry)}>
                <FileIcon entry={entry} size={64} thumb />
                <span className="fx-tile-name">{entry.name}</span>
              </button>
            ))}

            {view === "list" && (
              <div className="fx-table" role="grid">
                <div className="fx-thead" role="row">
                  {([["name", "Name"], ["modified", "Date Modified"], ["size", "Size"], ["kind", "Kind"]] as [SortKey, string][]).map(([key, label]) => (
                    <button key={key} role="columnheader" className={`fx-col-${key} ${sort.key === key ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); setSort((s) => ({ key, descending: s.key === key ? !s.descending : false })); }}>
                      {label}{sort.key === key && <span className={`fx-sort ${sort.descending ? "down" : ""}`}>⌃</span>}
                    </button>
                  ))}
                </div>
                {visible.map((entry) => (
                  <div key={entry.path} id={`fx-${entry.path}`} role="row" className={`fx-tr ${tileClass(entry)}`} onClick={select(entry)} onDoubleClick={() => open(entry)}
                    onContextMenu={(e) => { setSelected(entry.path); showMenu(e, itemMenu(entry)); }} {...dragProps(entry)}>
                    <span className="fx-col-name"><FileIcon entry={entry} size={18} /><span>{entry.name}</span></span>
                    <span className="fx-col-modified">{formatDate(entry.modified)}</span>
                    <span className="fx-col-size">{entry.directory ? "—" : formatSize(entry.size)}</span>
                    <span className="fx-col-kind">{kindLabel(entry)}</span>
                  </div>
                ))}
              </div>
            )}

            {view === "columns" && (
              <>
                {columnPaths.map((dir, i) => {
                  const list = dir === path ? visible : order(columns[dir] ?? []);
                  const next = columnPaths[i + 1];
                  return (
                    <div key={dir} className={`fx-column ${dir === path ? "current" : ""}`} onClick={() => { if (dir !== path) navigate(dir); setSelected(""); }} {...dropProps(dir)}>
                      {list.map((entry) => {
                        const on = entry.path === next || (dir === path && entry.path === selected);
                        return (
                          <div key={entry.path} id={dir === path ? `fx-${entry.path}` : undefined} className={`fx-cell ${on ? (dir === path ? "selected" : "trail") : ""} ${tileClass(entry).includes("cut") ? "cut" : ""} ${dropTarget === entry.path ? "drop" : ""}`}
                            onClick={(e) => { e.stopPropagation(); if (entry.directory) { navigate(entry.path); } else { if (dir !== path) navigate(dir); setSelected(entry.path); } }}
                            onDoubleClick={() => !entry.directory && open(entry)}
                            onContextMenu={(e) => { if (dir === path) setSelected(entry.path); showMenu(e, itemMenu(entry)); }} {...dragProps(entry)}>
                            <FileIcon entry={entry} size={18} />
                            <span>{entry.name}</span>
                            {entry.directory && <ChevronRight size={13} className="fx-cell-arrow" />}
                          </div>
                        );
                      })}
                      {!list.length && <p className="fx-column-empty">{columns[dir] || dir === path ? "Empty" : "…"}</p>}
                    </div>
                  );
                })}
                {item && !item.directory && !pane && <div className="fx-column fx-column-info"><Details entry={item} onOpen={() => open(item)} onLook={() => setQuickLook(true)} /></div>}
              </>
            )}
            {loading && !visible.length && <p className="fx-empty">Loading…</p>}
            {!loading && !error && !visible.length && view !== "columns" && (
              <p className="fx-empty">{search ? `No items match “${search}”.` : "This folder is empty. Drop files here to upload them into Linux."}</p>
            )}
          </div>
          {pane && (
            <aside className="fx-pane">
              {paneEntry ? <Details entry={paneEntry} onOpen={() => open(paneEntry)} onLook={() => setQuickLook(true)} />
                : <Details entry={{ name: baseName(path), path, directory: true, symlink: false, size: 0, modified: 0, mode: "drwxr-xr-x" }} count={visible.length} />}
            </aside>
          )}
        </div>

        <footer className="fx-pathbar">
          <nav aria-label="Path">
            {crumbs.map((crumb, i) => (
              <span key={crumb} className="fx-crumb">
                {i > 0 && <ChevronRight size={11} className="fx-crumb-sep" />}
                <button onClick={() => navigate(crumb)} {...dropProps(crumb)} className={dropTarget === crumb ? "drop" : ""}>
                  <FileIcon entry={{ name: baseName(crumb), path: crumb, directory: true, symlink: false, size: 0, modified: 0, mode: "" }} size={14} />
                  {baseName(crumb)}
                </button>
              </span>
            ))}
          </nav>
          <span className="fx-status">
            {busy ? "Working…" : `${visible.length} item${visible.length === 1 ? "" : "s"}${folderCount && visible.length !== folderCount ? ` · ${folderCount} folder${folderCount === 1 ? "" : "s"}` : ""}`}
            {clipboard && <> · {clipboard.cut ? "Moving" : "Copied"} “{clipboard.name}”</>}
          </span>
        </footer>
      </div>

      {menu && (
        <div className="fx-menu" style={{ left: menu.x, top: menu.y }} role="menu" onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
          {menu.items.map((m, i) => m === "-" ? <hr key={i} /> : (
            <button key={i} role="menuitem" disabled={m.disabled} className={m.danger ? "danger" : ""} onClick={() => { setMenu(null); m.run(); }}>
              <span className="fx-menu-check">{m.checked ? "✓" : ""}</span>
              <span>{m.label}</span>
              {m.hint && <kbd>{m.hint}</kbd>}
            </button>
          ))}
        </div>
      )}

      {quickLook && item && <QuickLook entry={item} onClose={() => setQuickLook(false)} onOpen={() => { setQuickLook(false); open(item); }} />}

      {dialog && (
        <div className="fx-sheet-shade" onClick={() => setDialog(null)}>
          <form className={`fx-sheet ${dialog.kind}`} role="dialog" aria-label={dialog.kind === "info" ? "Get Info" : dialog.kind === "delete" ? "Delete item" : "Name"}
            onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (dialog.kind === "info") setDialog(null); else submit(); }}>
            {dialog.kind === "info" && dialog.entry ? (
              <InfoSheet entry={dialog.entry} />
            ) : dialog.kind === "delete" ? (
              <>
                <h3>Delete “{dialog.name}”?</h3>
                <p>This removes it from Linux permanently{entries.find((e) => e.path === dialog.path)?.directory ? ", with everything inside it" : ""}. There is no trash.</p>
              </>
            ) : (
              <>
                <h3>{dialog.kind === "rename" ? "Rename" : dialog.kind === "folder" ? "New Folder" : "New File"}</h3>
                <input autoFocus aria-label="Name" value={dialog.name} spellCheck={false}
                  onFocus={(e) => { const dot = e.target.value.lastIndexOf("."); e.target.setSelectionRange(0, dot > 0 && dialog.kind !== "folder" ? dot : e.target.value.length); }}
                  onChange={(e) => setDialog({ ...dialog, name: e.target.value })} />
              </>
            )}
            {error && <p className="fx-sheet-error">{error}</p>}
            <div className="fx-sheet-actions">
              {dialog.kind !== "info" && <button type="button" onClick={() => { setDialog(null); setError(""); }}>Cancel</button>}
              <button type="submit" className={dialog.kind === "delete" ? "danger" : "primary"} disabled={busy}>
                {dialog.kind === "info" ? "Done" : dialog.kind === "delete" ? "Delete" : dialog.kind === "rename" ? "Rename" : "Create"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/** Preview pane and column-view details: big icon or thumbnail, then the facts. */
function Details({ entry, count, onOpen, onLook }: { entry: FileEntry; count?: number; onOpen?: () => void; onLook?: () => void }) {
  return (
    <div className="fx-details">
      <div className="fx-details-art"><FileIcon entry={entry} size={128} thumb={IMAGE.test(entry.name)} /></div>
      <strong className="fx-details-name">{entry.name}</strong>
      <small>{kindLabel(entry)}{entry.directory ? (count !== undefined ? ` · ${count} item${count === 1 ? "" : "s"}` : "") : ` · ${formatSize(entry.size)}`}</small>
      {entry.modified > 0 && (
        <dl>
          <dt>Modified</dt><dd>{formatDate(entry.modified)}</dd>
          <dt>Permissions</dt><dd className="mono">{entry.mode}</dd>
          <dt>Where</dt><dd className="mono">{entry.path.slice(0, entry.path.lastIndexOf("/")) || "/"}</dd>
        </dl>
      )}
      {(onOpen || onLook) && (
        <div className="fx-details-actions">
          {onLook && !entry.directory && <button onClick={onLook}><Eye size={13} /> Quick Look</button>}
          {onOpen && <button onClick={onOpen}>Open</button>}
        </div>
      )}
    </div>
  );
}

function InfoSheet({ entry }: { entry: FileEntry }) {
  return (
    <div className="fx-info">
      <div className="fx-info-head">
        <FileIcon entry={entry} size={56} thumb />
        <div><h3>{entry.name}</h3><small>{kindLabel(entry)}{entry.directory ? "" : ` · ${formatSize(entry.size)}`}</small></div>
      </div>
      <dl>
        <dt>Kind</dt><dd>{kindLabel(entry)}</dd>
        {!entry.directory && <><dt>Size</dt><dd>{formatSize(entry.size)} ({entry.size.toLocaleString()} bytes)</dd></>}
        <dt>Where</dt><dd className="mono">{entry.path.slice(0, entry.path.lastIndexOf("/")) || "/"}</dd>
        <dt>Modified</dt><dd>{entry.modified ? new Date(entry.modified * 1000).toLocaleString() : "—"}</dd>
        <dt>Permissions</dt><dd className="mono">{entry.mode}</dd>
        {entry.symlink && <><dt>Link</dt><dd>Symbolic link</dd></>}
        {entry.virtual && <><dt>Note</dt><dd>Lives only in the running kernel; read-only here.</dd></>}
      </dl>
    </div>
  );
}

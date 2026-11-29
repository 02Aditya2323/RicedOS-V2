import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { LinuxRuntime, type FileEntry } from "../LinuxRuntime";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  ClipboardPaste,
  Clock3,
  Copy,
  Download,
  Ellipsis,
  FileArchive,
  FileCode2,
  FileImage,
  FilePlus2,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  House,
  Info,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  RefreshCw,
  Search,
  Scissors,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { saveBlob } from "../workspace/download";
import { safeLocalStorageGet, safeLocalStorageSet } from "../idbMedia";
const joinPath = (dir: string, name: string) =>
  `${dir === "/" ? "" : dir}/${name}`;
function validName(name: string) {
  if (
    !name ||
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes("\0")
  )
    throw new Error("Enter a name without slashes or null characters.");
  return name;
}
const size = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KiB`
      : `${(n / 1048576).toFixed(1)} MiB`;
const kind = (entry: FileEntry) => {
  if (entry.directory) return "Folder";
  if (entry.symlink) return "Link";
  const ext = entry.name.split(".").pop()?.toLowerCase();
  if (["png", "jpg", "jpeg", "gif", "svg", "webp"].includes(ext || ""))
    return "Image";
  if (["mp4", "webm", "mp3", "ogg", "wav"].includes(ext || "")) return "Media";
  if (["zip", "tar", "gz", "xz", "7z"].includes(ext || "")) return "Archive";
  if (
    ["c", "h", "js", "ts", "tsx", "py", "sh", "json", "css", "html"].includes(
      ext || "",
    )
  )
    return "Code";
  return "Document";
};
function FileIcon({
  entry,
  large = false,
}: {
  entry: FileEntry;
  large?: boolean;
}) {
  const type = kind(entry);
  const glyphSize = large ? 30 : 18;
  return (
    <span
      className={`file-type-icon type-${type.toLowerCase()} ${large ? "large" : ""}`}
      aria-hidden="true"
    >
      {type === "Folder" ? (
        <Folder size={glyphSize} />
      ) : type === "Code" ? (
        <FileCode2 size={glyphSize} />
      ) : type === "Image" ? (
        <FileImage size={glyphSize} />
      ) : type === "Media" ? (
        <FileVideo size={glyphSize} />
      ) : type === "Archive" ? (
        <FileArchive size={glyphSize} />
      ) : type === "Link" ? (
        <Link2 size={glyphSize} />
      ) : (
        <FileText size={glyphSize} />
      )}
    </span>
  );
}
export function FileManager({
  initialPath,
  hidden,
  active,
  onTerminal,
  onCode,
  onEdit,
}: {
  initialPath: string;
  hidden: boolean;
  active: boolean;
  onTerminal: (path: string) => void;
  onCode: (path: string) => void;
  onEdit: (path: string) => void;
}) {
  const runtime = LinuxRuntime.getInstance();
  const [history, setHistory] = useState([initialPath]),
    [index, setIndex] = useState(0),
    [entries, setEntries] = useState<FileEntry[]>([]),
    [selected, setSelected] = useState("");
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [showHidden, setShowHidden] = useState(
      () => safeLocalStorageGet("weblinux_files_hidden") === "true",
    ),
    [address, setAddress] = useState(initialPath);
  const [dialog, setDialog] = useState<{
    kind: "folder" | "file" | "rename" | "delete" | "properties";
    name: string;
    path: string;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"details" | "icons">(() =>
    safeLocalStorageGet("weblinux_files_view") === "icons"
      ? "icons"
      : "details",
  );
  const [sort, setSort] = useState<"name" | "size" | "modified">("name");
  const [descending, setDescending] = useState(false);
  const [openMenu, setOpenMenu] = useState<
    "file" | "edit" | "view" | "go" | null
  >(null);
  const [clipboard, setClipboard] = useState<{
    path: string;
    name: string;
    cut: boolean;
  } | null>(null);
  const [bookmarks, setBookmarks] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(
        safeLocalStorageGet("weblinux_file_bookmarks") || "[]",
      );
      return Array.isArray(saved)
        ? saved.filter(
            (p): p is string => typeof p === "string" && p.startsWith("/"),
          )
        : [];
    } catch {
      return [];
    }
  });
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    entry?: FileEntry;
  } | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null),
    generation = useRef(0),
    reading = useRef(false),
    directoryCache = useRef(new Map<string, FileEntry[]>());
  const addressRef = useRef<HTMLInputElement>(null),
    searchRef = useRef<HTMLInputElement>(null),
    hostRef = useRef<HTMLDivElement>(null);
  const path = history[index],
    item = entries.find((e) => e.path === selected);
  const visible = useMemo(
    () =>
      entries
        .filter(
          (entry) =>
            (showHidden || !entry.name.startsWith(".")) &&
            entry.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
        )
        .sort((a, b) => {
          if (a.directory !== b.directory) return a.directory ? -1 : 1;
          const value =
            sort === "name"
              ? a.name.localeCompare(b.name, undefined, {
                  numeric: true,
                  sensitivity: "base",
                })
              : a[sort] - b[sort];
          return descending ? -value : value;
        }),
    [entries, showHidden, search, sort, descending],
  );
  const refresh = useCallback(
    async (quiet = false) => {
      if (reading.current && quiet) return;
      const generationId = ++generation.current;
      reading.current = true;
      if (!quiet) setLoading(true);
      try {
        const data = await runtime.listDirectory(path, true);
        if (generationId === generation.current) {
          setEntries(data);
          directoryCache.current.set(path, data);
          if (!quiet) setError("");
        }
      } catch (e) {
        if (generationId === generation.current)
          setError(String(e instanceof Error ? e.message : e));
      } finally {
        if (generationId === generation.current) {
          setLoading(false);
          reading.current = false;
        }
      }
    },
    [path, runtime],
  );
  useEffect(() => {
    setAddress(path);
    setSelected("");
    setSearch("");
    setMenu(null);
    const cached = runtime.peekDirectory(path) || directoryCache.current.get(path);
    setEntries(cached || []);
    void refresh(!!cached);
    return () => {
      generation.current++;
      reading.current = false;
    };
  }, [path, refresh]);
  useEffect(() => {
    // Every visible Files window follows live changes, including ones made by Linux itself.
    if (hidden) return;
    const changed = (event: Event) => {
      const paths: string[] = event instanceof CustomEvent && Array.isArray(event.detail?.paths) ? event.detail.paths : [];
      const relevant = !paths.length || paths.some((p) => p === path || p.slice(0, p.lastIndexOf("/") || 1) === path);
      if (relevant && document.visibilityState === "visible") void refresh(true);
    };
    runtime.addEventListener("files", changed);
    return () => runtime.removeEventListener("files", changed);
  }, [hidden, path, refresh, runtime]);
  useEffect(() => {
    if (hidden || !active) return;
    const update = () => {
      if (document.visibilityState === "visible") void refresh(true);
    };
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [hidden, active, refresh, runtime]);
  useEffect(() => {
    if (!hidden && active) void refresh(true);
  }, [hidden, active, refresh]);
  useEffect(() => {
    safeLocalStorageSet("weblinux_file_bookmarks", JSON.stringify(bookmarks));
  }, [bookmarks]);
  useEffect(() => {
    safeLocalStorageSet("weblinux_files_hidden", String(showHidden));
    safeLocalStorageSet("weblinux_files_view", view);
  }, [showHidden, view]);
  const navigate = (next: string) => {
    if (next === path) return;
    setHistory((h) => [...h.slice(0, index + 1), next]);
    setIndex(index + 1);
  };
  const parent =
    path === "/" ? "/" : path.slice(0, path.lastIndexOf("/")) || "/";
  const open = (entry: FileEntry) =>
    entry.directory ? navigate(entry.path) : onEdit(entry.path);
  const changeSort = (next: "name" | "size" | "modified") => {
    if (sort === next) setDescending((value) => !value);
    else {
      setSort(next);
      setDescending(false);
    }
  };
  const contextMenu = (event: React.MouseEvent, entry?: FileEntry) => {
    event.preventDefault();
    event.stopPropagation();
    if (entry) setSelected(entry.path);
    const bounds = hostRef.current!.getBoundingClientRect();
    setMenu({
      x: Math.max(4, Math.min(event.clientX - bounds.left, bounds.width - 190)),
      y: Math.max(4, Math.min(event.clientY - bounds.top, bounds.height - 300)),
      entry,
    });
  };
  const action = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    setMenu(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const upload = async (files: FileList | null) => {
    if (!files) return;
    const target = path;
    await action(async () => {
      for (const file of Array.from(files))
        await runtime.upload(joinPath(target, validName(file.name)), file);
    });
  };
  const download = (entry: FileEntry) => {
    void action(async () => {
      const blob = await runtime.download(entry.path);
      saveBlob(blob, entry.name);
    });
  };
  const copyToClipboard = (entry: FileEntry, cut: boolean) => {
    setClipboard({ path: entry.path, name: entry.name, cut });
    setOpenMenu(null);
    setMenu(null);
  };
  const paste = () => {
    if (!clipboard || busy) return;
    const source = clipboard;
    const destination = joinPath(path, source.name);
    if (source.cut && source.path === destination) {
      setClipboard(null);
      return;
    }
    void action(async () => {
      let target = destination;
      if (!source.cut && source.path === destination) {
        const dot = source.name.lastIndexOf(".");
        const base = dot > 0 ? source.name.slice(0, dot) : source.name;
        const ext = dot > 0 ? source.name.slice(dot) : "";
        let suffix = 1;
        do {
          target = joinPath(
            path,
            `${base} (copy${suffix === 1 ? "" : ` ${suffix}`})${ext}`,
          );
          suffix++;
        } while (entries.some((entry) => entry.path === target));
      }
      if (source.cut) {
        await runtime.rename(source.path, target);
        setClipboard(null);
      } else await runtime.copy(source.path, target);
    });
  };
  const backup = (folder: string) => {
    void action(async () => {
      const blob = await runtime.archiveDirectory(folder);
      saveBlob(
        blob,
        `RicedOS-${folder.split("/").pop() || "home"}-${new Date().toISOString().slice(0, 10)}.tar.gz`,
      );
    });
  };
  const addBookmark = () => {
    setBookmarks((current) =>
      current.includes(path) ? current : [...current, path],
    );
    setOpenMenu(null);
  };
  const submit = () => {
    if (!dialog) return;
    void action(async () => {
      if (dialog.kind === "delete") await runtime.remove(dialog.path);
      else if (dialog.kind === "rename")
        await runtime.rename(
          dialog.path,
          joinPath(path, validName(dialog.name)),
        );
      else if (dialog.kind === "folder")
        await runtime.createDirectory(joinPath(path, validName(dialog.name)));
      else await runtime.createFile(joinPath(path, validName(dialog.name)));
      setDialog(null);
    });
  };
  const parts = path.split("/").filter(Boolean);
  return (
    <div
      ref={hostRef}
      className="files-app"
      onClick={() => {
        if (menu) setMenu(null);
        if (openMenu) setOpenMenu(null);
      }}
      onKeyDown={(e) => {
        const editingText = !!(e.target as HTMLElement).closest(
          "input,textarea",
        );
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
          e.preventDefault();
          addressRef.current?.focus();
          addressRef.current?.select();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
          e.preventDefault();
          searchRef.current?.focus();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "h") {
          e.preventDefault();
          setShowHidden((value) => !value);
        }
        if (
          !editingText &&
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "c" &&
          item
        ) {
          e.preventDefault();
          copyToClipboard(item, false);
        }
        if (
          !editingText &&
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "x" &&
          item
        ) {
          e.preventDefault();
          copyToClipboard(item, true);
        }
        if (
          !editingText &&
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "v" &&
          clipboard
        ) {
          e.preventDefault();
          paste();
        }
        if (e.altKey && e.key === "ArrowUp") {
          e.preventDefault();
          navigate(parent);
        }
        if (e.key === "Escape") {
          setMenu(null);
          setOpenMenu(null);
          setDialog(null);
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy) void upload(e.dataTransfer.files);
      }}
    >
      <div className="files-menubar" onClick={(e) => e.stopPropagation()}>
        {(["file", "edit", "view", "go"] as const).map((name) => (
          <div className="files-menu-group" key={name}>
            <button
              className={openMenu === name ? "open" : ""}
              onClick={() => setOpenMenu(openMenu === name ? null : name)}
              aria-expanded={openMenu === name}
            >
              {name[0].toUpperCase() + name.slice(1)}
            </button>
            {openMenu === name && (
              <div className="files-menu-popup" role="menu">
                {name === "file" && (
                  <>
                    <button
                      onClick={() => {
                        setDialog({ kind: "folder", name: "", path });
                        setOpenMenu(null);
                      }}
                    >
                      New folder
                    </button>
                    <button
                      onClick={() => {
                        setDialog({ kind: "file", name: "", path });
                        setOpenMenu(null);
                      }}
                    >
                      New file
                    </button>
                    <button
                      onClick={() => {
                        uploadRef.current?.click();
                        setOpenMenu(null);
                      }}
                    >
                      Upload from computer
                    </button>
                    {path === "/home/user" || path.startsWith("/home/user/") ? (
                      <button
                        onClick={() => {
                          backup(path);
                          setOpenMenu(null);
                        }}
                      >
                        Download folder backup
                      </button>
                    ) : null}
                  </>
                )}
                {name === "edit" && (
                  <>
                    <button
                      disabled={!item}
                      onClick={() => item && copyToClipboard(item, false)}
                    >
                      Copy <span>Ctrl+C</span>
                    </button>
                    <button
                      disabled={!item}
                      onClick={() => item && copyToClipboard(item, true)}
                    >
                      Cut <span>Ctrl+X</span>
                    </button>
                    <button
                      disabled={!clipboard}
                      onClick={() => {
                        paste();
                        setOpenMenu(null);
                      }}
                    >
                      Paste <span>Ctrl+V</span>
                    </button>
                    <hr />
                    <button
                      disabled={!item}
                      onClick={() => {
                        if (item)
                          setDialog({
                            kind: "rename",
                            name: item.name,
                            path: item.path,
                          });
                        setOpenMenu(null);
                      }}
                    >
                      Rename <span>F2</span>
                    </button>
                    <button
                      disabled={!item}
                      onClick={() => {
                        if (item)
                          setDialog({
                            kind: "delete",
                            name: item.name,
                            path: item.path,
                          });
                        setOpenMenu(null);
                      }}
                    >
                      Delete <span>Del</span>
                    </button>
                  </>
                )}
                {name === "view" && (
                  <>
                    <button
                      onClick={() => {
                        setView("details");
                        setOpenMenu(null);
                      }}
                    >
                      Detailed list {view === "details" ? "✓" : ""}
                    </button>
                    <button
                      onClick={() => {
                        setView("icons");
                        setOpenMenu(null);
                      }}
                    >
                      Icon view {view === "icons" ? "✓" : ""}
                    </button>
                    <button
                      onClick={() => {
                        setShowHidden(!showHidden);
                        setOpenMenu(null);
                      }}
                    >
                      Show hidden files {showHidden ? "✓" : ""}
                    </button>
                    <button
                      onClick={() => {
                        void refresh();
                        setOpenMenu(null);
                      }}
                    >
                      Refresh
                    </button>
                  </>
                )}
                {name === "go" && (
                  <>
                    <button
                      onClick={() => {
                        navigate("/home/user");
                        setOpenMenu(null);
                      }}
                    >
                      Home
                    </button>
                    <button
                      onClick={() => {
                        navigate(parent);
                        setOpenMenu(null);
                      }}
                    >
                      Parent folder
                    </button>
                    <button
                      onClick={() => {
                        navigate("/");
                        setOpenMenu(null);
                      }}
                    >
                      File System
                    </button>
                    <hr />
                    <button onClick={addBookmark}>Bookmark this folder</button>
                    <button
                      onClick={() => {
                        onTerminal(path);
                        setOpenMenu(null);
                      }}
                    >
                      Open terminal here
                    </button>
                    <button onClick={() => { onCode(path); setOpenMenu(null); }}>Open folder in Code</button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="files-nav">
        <div className="files-nav-buttons">
          <button
            disabled={!index || busy}
            onClick={() => setIndex((i) => i - 1)}
            aria-label="Back"
          >
            <ArrowLeft size={17} />
          </button>
          <button
            disabled={index === history.length - 1 || busy}
            onClick={() => setIndex((i) => i + 1)}
            aria-label="Forward"
          >
            <ArrowRight size={17} />
          </button>
          <button
            disabled={path === "/" || busy}
            onClick={() => navigate(parent)}
            aria-label="Parent folder"
            title="Parent folder"
          >
            <ArrowUp size={17} />
          </button>
          <button
            onClick={() => navigate("/home/user")}
            aria-label="Home"
            title="Home"
          >
            <House size={17} />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (address.startsWith("/")) navigate(address);
            else setError("Enter an absolute path starting with /.");
          }}
        >
          <span className="files-address-icon">
            <Search size={15} />
          </span>
          <input
            ref={addressRef}
            aria-label="Folder path"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </form>
        <button
          onClick={() => void refresh()}
          aria-label="Refresh"
          title="Refresh"
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="files-content">
        <aside className="files-sidebar" aria-label="Places">
          <div className="files-sidebar-heading">PLACES</div>
          <button
            className={path === "/home/user" ? "current" : ""}
            onClick={() => navigate("/home/user")}
          >
            <House size={16} /> <span>Home</span>
          </button>
          <button
            className={path === "/tmp" ? "current" : ""}
            onClick={() => navigate("/tmp")}
          >
            <Clock3 size={16} /> <span>Temporary</span>
          </button>
          {bookmarks.length > 0 && (
            <>
              <div className="files-sidebar-heading">BOOKMARKS</div>
              {bookmarks.map((bookmark) => (
                <div className="files-bookmark" key={bookmark}>
                  <button
                    className={path === bookmark ? "current" : ""}
                    onClick={() => navigate(bookmark)}
                    title={bookmark}
                  >
                    <Bookmark size={16} />
                    <span>{bookmark.split("/").pop() || "/"}</span>
                  </button>
                  <button
                    className="files-bookmark-remove"
                    aria-label={`Remove bookmark ${bookmark}`}
                    title="Remove bookmark"
                    onClick={() =>
                      setBookmarks((current) =>
                        current.filter((value) => value !== bookmark),
                      )
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
            </>
          )}
          <div className="files-sidebar-heading">DEVICES</div>
          <button
            className={path === "/" ? "current" : ""}
            onClick={() => navigate("/")}
          >
            <HardDrive size={16} /> <span>File System</span>
          </button>
          <div className="files-sidebar-heading">ACTIONS</div>
          <button onClick={() => onTerminal(path)}>
            <Terminal size={16} /> <span>Terminal here</span>
          </button>
          <button onClick={() => onCode(path)}>
            <FileCode2 size={16} /> <span>Open in Code</span>
          </button>
        </aside>
        <div className="files-main">
          <div className="files-folder-heading">
            <div className="files-folder-emblem">
              <FolderOpen size={24} />
            </div>
            <div className="files-folder-ident">
              <strong>
                {path === "/" ? "File System" : parts[parts.length - 1]}
              </strong>
              <span>{path}</span>
            </div>
            <button
              className={bookmarks.includes(path) ? "is-bookmarked" : ""}
              title={
                bookmarks.includes(path) ? "Remove bookmark" : "Bookmark folder"
              }
              onClick={() =>
                setBookmarks((current) =>
                  current.includes(path)
                    ? current.filter((value) => value !== path)
                    : [...current, path],
                )
              }
            >
              <Bookmark size={17} />{" "}
              <span>{bookmarks.includes(path) ? "Saved" : "Bookmark"}</span>
            </button>
          </div>
          <nav className="breadcrumbs" aria-label="Folder breadcrumbs">
            <button onClick={() => navigate("/")}>File System</button>
            {parts.map((part, i) => (
              <button
                key={i}
                onClick={() => navigate("/" + parts.slice(0, i + 1).join("/"))}
              >
                {part}
              </button>
            ))}
          </nav>
          <div className="files-toolbar">
            <button
              disabled={busy}
              onClick={() => setDialog({ kind: "folder", name: "", path })}
            >
              <FolderPlus size={16} />
              New folder
            </button>
            <button
              disabled={busy}
              onClick={() => setDialog({ kind: "file", name: "", path })}
            >
              <FilePlus2 size={16} /> New file
            </button>
            <button disabled={busy} onClick={() => uploadRef.current?.click()}>
              <Upload size={16} /> Upload
            </button>
            <button
              disabled={!clipboard || busy}
              onClick={paste}
              title={
                clipboard
                  ? `Paste ${clipboard.name}`
                  : "Copy or cut a file first"
              }
            >
              <ClipboardPaste size={16} /> Paste
            </button>
            <div className="files-toolbar-spacer" />
            <input
              ref={searchRef}
              className="files-search"
              aria-label="Find in folder"
              placeholder="Find in folder"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              className={view === "details" ? "selected-view" : ""}
              onClick={() => setView("details")}
              aria-label="Detailed view"
              title="Detailed view"
            >
              <List size={17} />
            </button>
            <button
              className={view === "icons" ? "selected-view" : ""}
              onClick={() => setView("icons")}
              aria-label="Icon view"
              title="Icon view"
            >
              <LayoutGrid size={17} />
            </button>
            <button
              className={showHidden ? "selected-view" : ""}
              onClick={() => setShowHidden((value) => !value)}
              aria-label="Show hidden files"
              title="Show hidden files (Ctrl+H)"
            >
              <Ellipsis size={17} />
            </button>
          </div>
          <input
            ref={uploadRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = "";
            }}
          />
          {error && (
            <div className="app-error" role="alert">
              {error}
            </div>
          )}
          {item && (
            <div className="files-selection-bar">
              <FileIcon entry={item} />
              <strong title={item.path}>{item.name}</strong>
              <span>
                {kind(item)}
                {item.directory ? "" : ` · ${size(item.size)}`}
              </span>
              <div className="files-selection-spacer" />
              <button
                disabled={busy}
                onClick={() => copyToClipboard(item, false)}
                title="Copy"
              >
                <Copy size={15} /> Copy
              </button>
              <button
                disabled={busy}
                onClick={() => copyToClipboard(item, true)}
                title="Cut"
              >
                <Scissors size={15} /> Cut
              </button>
              {item.directory ? (
                <button
                  disabled={busy}
                  onClick={() => onTerminal(item.path)}
                  title="Open a terminal in this folder"
                >
                  <Terminal size={15} /> Terminal
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={() => download(item)}
                  title="Download"
                >
                  <Download size={15} /> Download
                </button>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  setDialog({
                    kind: "rename",
                    name: item.name,
                    path: item.path,
                  })
                }
                title="Rename"
              >
                <Pencil size={15} />
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  setDialog({
                    kind: "properties",
                    name: item.name,
                    path: item.path,
                  })
                }
                title="Properties"
              >
                <Info size={15} />
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  setDialog({
                    kind: "delete",
                    name: item.name,
                    path: item.path,
                  })
                }
                title="Delete"
              >
                <Trash2 size={15} />
              </button>
            </div>
          )}
          <div
            className={`file-list ${view === "icons" ? "icon-mode" : ""}`}
            tabIndex={0}
            onContextMenu={(e) => contextMenu(e)}
            onKeyDown={(e) => {
              if ((e.target as HTMLElement).closest("button,input")) return;
              if (e.key === "Enter" && item) {
                e.preventDefault();
                open(item);
              }
              if (e.key === "F2" && item) {
                e.preventDefault();
                setDialog({ kind: "rename", name: item.name, path: item.path });
              }
              if (e.key === "Delete" && item) {
                e.preventDefault();
                setDialog({ kind: "delete", name: item.name, path: item.path });
              }
            }}
          >
            {view === "details" ? (
              <table>
                <thead>
                  <tr>
                    <th>
                      <button onClick={() => changeSort("name")}>
                        Name {sort === "name" ? (descending ? "↓" : "↑") : ""}
                      </button>
                    </th>
                    <th>
                      <button onClick={() => changeSort("size")}>
                        Size {sort === "size" ? (descending ? "↓" : "↑") : ""}
                      </button>
                    </th>
                    <th>Type</th>
                    <th>
                      <button onClick={() => changeSort("modified")}>
                        Modified{" "}
                        {sort === "modified" ? (descending ? "↓" : "↑") : ""}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((entry) => (
                    <tr
                      key={entry.path}
                      className={selected === entry.path ? "selected" : ""}
                      onClick={() => setSelected(entry.path)}
                      onDoubleClick={() => open(entry)}
                      onContextMenu={(e) => contextMenu(e, entry)}
                    >
                      <td>
                        <button
                          className="file-name"
                          aria-label={entry.name}
                          onClick={() => setSelected(entry.path)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.stopPropagation();
                              entry.directory
                                ? navigate(entry.path)
                                : onEdit(entry.path);
                            }
                          }}
                        >
                          <FileIcon entry={entry} />
                          <span>
                            {entry.name}
                            {entry.symlink ? " ↗" : ""}
                          </span>
                        </button>
                      </td>
                      <td>{entry.directory ? "—" : size(entry.size)}</td>
                      <td>{kind(entry)}</td>
                      <td>
                        {entry.modified
                          ? new Date(entry.modified * 1000).toLocaleString()
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="files-icon-grid">
                {visible.map((entry) => (
                  <button
                    key={entry.path}
                    className={`files-icon-item ${selected === entry.path ? "selected" : ""}`}
                    onClick={() => setSelected(entry.path)}
                    onDoubleClick={() => open(entry)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        open(entry);
                      }
                    }}
                    onContextMenu={(e) => contextMenu(e, entry)}
                    title={entry.name}
                  >
                    <FileIcon entry={entry} large />
                    <span>{entry.name}</span>
                  </button>
                ))}
              </div>
            )}
            {loading && <p className="app-empty">Loading folder…</p>}
            {!loading && !error && !visible.length && (
              <p className="app-empty">
                {search
                  ? "No matching items in this folder."
                  : "This folder is empty. Drop files here to upload."}
              </p>
            )}
          </div>
          <div className="files-footer">
            <span>
              {busy
                ? "Working…"
                : `${visible.length} item${visible.length === 1 ? "" : "s"}${item ? ` · ${item.name}${item.directory ? "" : ` · ${size(item.size)}`}` : ""}${clipboard ? ` · ${clipboard.cut ? "Move" : "Copy"}: ${clipboard.name}` : ""}`}
            </span>
            <span className="files-footer-hint">
              {search
                ? "Filtered view"
                : "Double-click to open · Right-click for actions"}
            </span>
          </div>
        </div>
      </div>
      {menu && (
        <div
          className="files-context-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
          onClick={(e) => e.stopPropagation()}
        >
          {menu.entry ? (
            <>
              <button
                onClick={() => {
                  open(menu.entry!);
                  setMenu(null);
                }}
              >
                {menu.entry.directory ? "Open folder" : "Open"}
              </button>
              {menu.entry.directory ? (
                <>
                  <button onClick={() => { onCode(menu.entry!.path); setMenu(null); }}>Open folder in Code</button>
                  <button onClick={() => { onTerminal(menu.entry!.path); setMenu(null); }}>Open terminal here</button>
                </>
              ) : (
                <button onClick={() => download(menu.entry!)}>Download</button>
              )}
              {menu.entry.directory &&
                (menu.entry.path === "/home/user" ||
                  menu.entry.path.startsWith("/home/user/")) && (
                  <button
                    onClick={() => {
                      backup(menu.entry!.path);
                      setMenu(null);
                    }}
                  >
                    Download folder backup
                  </button>
                )}
              <hr />
              <button onClick={() => copyToClipboard(menu.entry!, false)}>
                Copy
              </button>
              <button onClick={() => copyToClipboard(menu.entry!, true)}>
                Cut
              </button>
              <button
                onClick={() => {
                  setDialog({
                    kind: "rename",
                    name: menu.entry!.name,
                    path: menu.entry!.path,
                  });
                  setMenu(null);
                }}
              >
                Rename
              </button>
              <button
                onClick={() => {
                  setDialog({
                    kind: "properties",
                    name: menu.entry!.name,
                    path: menu.entry!.path,
                  });
                  setMenu(null);
                }}
              >
                Properties
              </button>
              <button
                className="danger"
                onClick={() => {
                  setDialog({
                    kind: "delete",
                    name: menu.entry!.name,
                    path: menu.entry!.path,
                  });
                  setMenu(null);
                }}
              >
                Delete
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  setDialog({ kind: "folder", name: "", path });
                  setMenu(null);
                }}
              >
                New folder
              </button>
              <button
                onClick={() => {
                  setDialog({ kind: "file", name: "", path });
                  setMenu(null);
                }}
              >
                New file
              </button>
              <button
                onClick={() => {
                  void refresh();
                  setMenu(null);
                }}
              >
                Refresh
              </button>
              <button
                disabled={!clipboard}
                onClick={() => {
                  paste();
                  setMenu(null);
                }}
              >
                Paste
              </button>
            </>
          )}
        </div>
      )}
      {dialog && (
        <div className="app-dialog-shade">
          <form
            className="app-dialog"
            role="dialog"
            aria-label={
              dialog.kind === "delete"
                ? "Delete item"
                : dialog.kind === "properties"
                  ? "Properties"
                  : "File name"
            }
            onSubmit={(e) => {
              e.preventDefault();
              if (dialog.kind === "properties") setDialog(null);
              else submit();
            }}
          >
            <h3>
              {dialog.kind === "delete"
                ? "Delete this item?"
                : dialog.kind === "properties"
                  ? "Properties"
                  : dialog.kind === "rename"
                    ? "Rename item"
                    : dialog.kind === "folder"
                      ? "Create folder"
                      : "Create file"}
            </h3>
            {dialog.kind === "delete" ? (
              <p>Delete “{dialog.name}” and its contents permanently?</p>
            ) : dialog.kind === "properties" ? (
              <div className="files-properties">
                <p>
                  <b>Name</b>
                  <span>{dialog.name}</span>
                </p>
                <p>
                  <b>Path</b>
                  <span>{dialog.path}</span>
                </p>
                <p>
                  <b>Type</b>
                  <span>{item ? kind(item) : "Item"}</span>
                </p>
                <p>
                  <b>Size</b>
                  <span>{item ? size(item.size) : "—"}</span>
                </p>
                <p>
                  <b>Modified</b>
                  <span>
                    {item?.modified
                      ? new Date(item.modified * 1000).toLocaleString()
                      : "—"}
                  </span>
                </p>
                <p>
                  <b>Permissions</b>
                  <span>{item?.mode || "—"}</span>
                </p>
              </div>
            ) : (
              <input
                autoFocus
                aria-label="Name"
                value={dialog.name}
                onChange={(e) => setDialog({ ...dialog, name: e.target.value })}
              />
            )}
            {error && <p className="app-error">{error}</p>}
            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDialog(null);
                  setError("");
                }}
              >
                {dialog.kind === "properties" ? "Close" : "Cancel"}
              </button>
              {dialog.kind !== "properties" && (
                <button disabled={busy} type="submit">
                  {dialog.kind === "delete" ? "Delete permanently" : "Save"}
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

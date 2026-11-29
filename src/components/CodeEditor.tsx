import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LinuxRuntime, type FileEntry } from "../LinuxRuntime";
import type { CloseGuard } from "../workspace/useDesktop";
import { readEditorDraft, saveEditorDraft, deleteEditorDraft } from "../workspace/editorDrafts";
import { GitPanel } from "./GitPanel";
import {
  ChevronDown, ChevronRight, Code2, FileCode2, FilePlus2, Folder,
  FolderOpen, FolderPlus, PanelLeftClose, PanelLeftOpen, RefreshCw,
  GitBranch, Search, Terminal, X, Save,
} from "lucide-react";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, rectangularSelection, crosshairCursor } from "@codemirror/view";
import { EditorState, Compartment } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, indentOnInput, syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { search, searchKeymap } from "@codemirror/search";
import { autocompletion, closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";

type Tab = { path: string; text: string; saved: string; revision: string; loading: boolean; saving: boolean; error: string; notice: string; loaded: boolean; recoverDraft: boolean };
const HOME = "/home/user";
const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";
const nameOf = (path: string) => path.split("/").pop() || path;
const join = (path: string, name: string) => `${path === "/" ? "" : path}/${name}`;
const initialTab = (path: string): Tab => ({ path, text: "", saved: "", revision: "", loading: true, saving: false, error: "", notice: "", loaded: false, recoverDraft: true });
const codeExtension = (path: string) => {
  const lower = nameOf(path).toLowerCase();
  if (lower.endsWith(".tsx") || lower.endsWith(".ts")) return "TypeScript";
  if (lower.endsWith(".jsx") || lower.endsWith(".js")) return "JavaScript";
  if (lower.endsWith(".py")) return "Python";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "HTML";
  if (lower.endsWith(".css")) return "CSS";
  if (lower.endsWith(".json")) return "JSON";
  if (lower.endsWith(".md")) return "Markdown";
  if (lower.endsWith(".sql")) return "SQL";
  if ([".c", ".h", ".cpp", ".hpp", ".cc"].some((ext) => lower.endsWith(ext))) return "C/C++";
  if (lower.endsWith(".rs")) return "Rust";
  if (lower.endsWith(".java")) return "Java";
  if (lower.endsWith(".php")) return "PHP";
  if (lower.endsWith(".xml") || lower.endsWith(".svg")) return "XML";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "YAML";
  return "Plain text";
};
async function languageFor(path: string) {
  switch (codeExtension(path)) {
    case "TypeScript": return (await import("@codemirror/lang-javascript")).javascript({ typescript: true, jsx: path.endsWith("x") });
    case "JavaScript": return (await import("@codemirror/lang-javascript")).javascript({ jsx: path.endsWith("x") });
    case "Python": return (await import("@codemirror/lang-python")).python();
    case "HTML": return (await import("@codemirror/lang-html")).html();
    case "CSS": return (await import("@codemirror/lang-css")).css();
    case "JSON": return (await import("@codemirror/lang-json")).json();
    case "Markdown": return (await import("@codemirror/lang-markdown")).markdown();
    case "SQL": return (await import("@codemirror/lang-sql")).sql();
    case "C/C++": return (await import("@codemirror/lang-cpp")).cpp();
    case "Rust": return (await import("@codemirror/lang-rust")).rust();
    case "Java": return (await import("@codemirror/lang-java")).java();
    case "PHP": return (await import("@codemirror/lang-php")).php();
    case "XML": return (await import("@codemirror/lang-xml")).xml();
    case "YAML": return (await import("@codemirror/lang-yaml")).yaml();
    default: return [];
  }
}

function FileBadge({ path }: { path: string }) {
  const language = codeExtension(path);
  const badges: Record<string, [string, string]> = {
    TypeScript: ["TS", "#7bbcff"], JavaScript: ["JS", "#f2d578"], Python: ["PY", "#9acaef"],
    JSON: ["{}", "#e6be7b"], Markdown: ["MD", "#c6b7e8"], CSS: ["#", "#b89cee"],
    HTML: ["<>", "#efac88"], "C/C++": ["C", "#8bc7f2"], Rust: ["RS", "#dcab87"],
  };
  const badge = badges[language];
  return badge ? <span className="code-file-badge" style={{ color: badge[1] }} title={language}>{badge[0]}</span> : <FileCode2 size={15} />;
}

const codeColors = HighlightStyle.define([
  { tag: tags.keyword, color: "#c792ea" }, { tag: tags.string, color: "#c3e88d" },
  { tag: tags.comment, color: "#7389a6", fontStyle: "italic" },
  { tag: [tags.number, tags.bool, tags.null], color: "#f7b978" },
  { tag: tags.function(tags.variableName), color: "#82cfff" },
  { tag: [tags.typeName, tags.className], color: "#ffcb6b" },
  { tag: tags.operator, color: "#89ddff" }, { tag: tags.propertyName, color: "#a6c8ff" },
]);
function CodePane({ tab, onChange, onSave, active }: { tab: Tab; onChange: (text: string) => void; onSave: () => void; active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  useEffect(() => {
    if (!host.current) return;
    const language = new Compartment();
    const editor = new EditorView({
      state: EditorState.create({
        doc: tab.text,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), history(), foldGutter(), drawSelection(),
          indentOnInput(), bracketMatching(), closeBrackets(), autocompletion(), rectangularSelection(),
          crosshairCursor(), highlightActiveLine(), syntaxHighlighting(codeColors),
          search(), language.of([]), EditorView.lineWrapping,
          keymap.of([{ key: "Mod-s", run: () => { onSaveRef.current(); return true; } }, indentWithTab, ...closeBracketsKeymap, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
          EditorView.theme({
            "&": { height: "100%", backgroundColor: "#0d1522", color: "#d8e4f8", fontSize: "12px" },
            ".cm-scroller": { overflow: "auto", fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace", lineHeight: "1.65" },
            ".cm-content": { caretColor: "#a9d9ff", minHeight: "100%", padding: "12px 0" },
            ".cm-gutters": { backgroundColor: "#101c2b", borderRight: "1px solid #ffffff15", color: "#7487a2" },
            ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "#ffffff0b" },
            "&.cm-focused .cm-selectionBackground, ::selection": { backgroundColor: "#4b86bb66" },
            ".cm-cursor": { borderLeftColor: "#aadfff" },
          }, { dark: true }),
          EditorView.darkTheme.of(true),
        ],
      }),
      parent: host.current,
    });
    view.current = editor;
    let mounted = true;
    void languageFor(tab.path).then((extension) => {
      if (mounted) editor.dispatch({ effects: language.reconfigure(extension) });
    });

    return () => { mounted = false; view.current = null; editor.destroy(); };
  }, [tab.path]);
  useEffect(() => { if (active) { view.current?.requestMeasure(); view.current?.focus(); } }, [active]);
  return <div style={{ display: active ? undefined : "none" }} className="code-editor-host" ref={host} aria-label={`Edit ${tab.path}`} />;
}

function DraftPersistence({ tab, onFailure }: { tab: Tab; onFailure: () => void }) {
  useEffect(() => {
    if (!tab.loaded || tab.saving) return;
    const timer = setTimeout(() => {
      const operation = tab.text === tab.saved
        ? deleteEditorDraft(tab.path)
        : saveEditorDraft({ path: tab.path, text: tab.text, revision: tab.revision, updated: Date.now() });
      void operation.catch(onFailure);
    }, tab.text === tab.saved ? 0 : 700);
    return () => clearTimeout(timer);
  }, [tab.path, tab.text, tab.saved, tab.revision, tab.loaded, tab.saving, onFailure]);
  return null;
}

export function CodeEditor({ windowId, initialPath, registerClose, onTerminal }: {
  windowId: string;
  initialPath: string;
  registerClose: (fn: CloseGuard) => () => void;
  onTerminal: (path: string) => void;
}) {
  const runtime = LinuxRuntime.getInstance();
  const initialFolder = initialPath === HOME || initialPath.endsWith("/") ? initialPath.replace(/\/$/, "") || "/" : parentOf(initialPath);
  const [root, setRoot] = useState(initialFolder);
  const [rootInput, setRootInput] = useState(initialFolder);
  const [targetFolder, setTargetFolder] = useState(initialFolder);
  const [tree, setTree] = useState<Record<string, FileEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([initialFolder]));
  const [tabs, setTabs] = useState<Tab[]>(() => initialPath !== HOME && !initialPath.endsWith("/") ? [initialTab(initialPath)] : []);
  const [active, setActive] = useState(initialPath !== HOME && !initialPath.endsWith("/") ? initialPath : "");
  const [sidebar, setSidebar] = useState(true);
  const [sidebarMode, setSidebarMode] = useState<"explorer" | "git">("explorer");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [draftError, setDraftError] = useState(false);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const current = tabs.find((tab) => tab.path === active);
  const dirty = tabs.some((tab) => tab.loaded && tab.text !== tab.saved);
  const updateTab = useCallback((path: string, patch: Partial<Tab>) => {
    setTabs((list) => list.map((tab) => tab.path === path ? { ...tab, ...patch } : tab));
  }, []);
  const loadDirectory = useCallback(async (path: string) => {
    try {
      const cached = runtime.peekDirectory(path);
      if (cached) setTree((old) => ({ ...old, [path]: cached }));
      const entries = await runtime.listDirectory(path);
      setTree((old) => ({ ...old, [path]: entries }));
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [runtime]);
  useEffect(() => { void loadDirectory(root); }, [root, loadDirectory]);
  useEffect(() => {
    const changed = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.kind === "content") return;
      const paths: string[] = event instanceof CustomEvent && Array.isArray(event.detail?.paths) ? event.detail.paths : [];
      for (const folder of expanded) {
        if (!paths.length || paths.some((path) => path === folder || parentOf(path) === folder)) void loadDirectory(folder);
      }
    };
    runtime.addEventListener("files", changed);
    return () => runtime.removeEventListener("files", changed);
  }, [expanded, loadDirectory, runtime]);
  const openFile = useCallback((path: string) => {
    setTabs((list) => list.some((tab) => tab.path === path) ? list : [...list, initialTab(path)]);
    setActive(path);
  }, []);
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; path: string }>).detail;
      if (detail?.id !== windowId) return;
      if (detail.path.endsWith("/")) {
        const folder = detail.path.replace(/\/$/, "") || "/";
        setRoot(folder);
        setRootInput(folder);
        setTargetFolder(folder);
        setExpanded(new Set([folder]));
      } else openFile(detail.path);
    };
    window.addEventListener("ricedos-code-open", handle);
    return () => window.removeEventListener("ricedos-code-open", handle);
  }, [windowId, openFile]);
  useEffect(() => {
    const pending = tabs.filter((tab) => tab.loading && !tab.loaded && !tab.error);
    if (!pending.length) return;
    for (const tab of pending) {
      updateTab(tab.path, { loading: false });
      void runtime.readFile(tab.path).then(async (file) => {
        const draft = tab.recoverDraft ? await readEditorDraft(tab.path).catch(() => undefined) : undefined;
        const recover = draft && draft.text !== file.text;
        updateTab(tab.path, {
          text: recover ? draft.text : file.text, saved: file.text,
          revision: recover ? draft.revision : file.revision,
          notice: recover ? draft.revision === file.revision
            ? "Unsaved edits recovered from this browser." : "Unsaved edits recovered. The disk file changed since the draft; review before saving."
            : "",
          loaded: true, loading: false, recoverDraft: true,
        });
      }).catch((e) => {
        updateTab(tab.path, { error: e instanceof Error ? e.message : String(e), loading: false });
      });
    }
  }, [tabs, runtime, updateTab]);
  const save = useCallback(async (path: string) => {
    const tab = tabsRef.current.find((item) => item.path === path);
    if (!tab || !tab.loaded || tab.saving || tab.text === tab.saved) return;
    const snapshot = tab.text;
    updateTab(path, { saving: true, error: "" });
    try {
      const result = await runtime.writeFile(path, snapshot, tab.revision);
      updateTab(path, { revision: result.revision, saved: snapshot, saving: false });
    } catch (e) {
      updateTab(path, { saving: false, error: e instanceof Error ? e.message : String(e) });
    }
  }, [runtime, updateTab]);
  useEffect(() => registerClose(() => {
    const unsaved = tabsRef.current.filter((tab) => tab.loaded && tab.text !== tab.saved);
    if (unsaved.length && !confirm("Discard unsaved changes in Code?")) return false;
    for (const tab of tabsRef.current) void deleteEditorDraft(tab.path).catch(() => undefined);
    return true;
  }), [registerClose]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const closeTab = (path: string) => {
    const tab = tabs.find((item) => item.path === path);
    if (tab?.loaded && tab.text !== tab.saved && !confirm(`Discard unsaved changes to ${nameOf(path)}?`)) return;
    const next = tabs.filter((item) => item.path !== path);
    void deleteEditorDraft(path).catch(() => undefined);
    setTabs(next);
    if (active === path) setActive(next[next.length - 1]?.path || "");
  };
  const reloadTab = (tab: Tab) => {
    if (tab.loaded && tab.text !== tab.saved && !confirm("Discard this draft and reload the file from disk?")) return;
    updateTab(tab.path, { error: "", notice: "", loaded: false, loading: true, recoverDraft: false });
  };
  const toggleFolder = (path: string) => {
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(path)) next.delete(path); else { next.add(path); if (!tree[path]) void loadDirectory(path); }
      return next;
    });
  };
  const create = async (directory: boolean) => {
    const name = prompt(directory ? "Folder name" : "File name");
    if (name === null) return;
    if (!name.trim() || name === "." || name === ".." || name.includes("/") || name.includes("\0")) {
      setError("Enter a valid name without slashes."); return;
    }
    const path = join(targetFolder, name);
    try {
      if (directory) await runtime.createDirectory(path); else await runtime.createFile(path);
      if (!directory) openFile(path);
      setExpanded((old) => new Set(old).add(targetFolder));
      void loadDirectory(targetFolder);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const rows = (path: string, depth: number): ReactNode => {
    if (depth > 20) return null;
    return tree[path]?.map((entry) => (
      <div key={entry.path}>
        <button className={`code-tree-row ${active === entry.path || targetFolder === entry.path ? "selected" : ""}`} style={{ paddingLeft: 12 + depth * 14 }}
          onClick={() => { if (entry.directory) { setTargetFolder(entry.path); toggleFolder(entry.path); } else openFile(entry.path); }} title={entry.path}>
          {entry.directory ? (expanded.has(entry.path) ? <ChevronDown size={13} /> : <ChevronRight size={13} />) : <span className="code-tree-spacer" />}
          {entry.directory ? (expanded.has(entry.path) ? <FolderOpen size={15} /> : <Folder size={15} />) : <FileBadge path={entry.path} />}
          <span>{entry.name}</span>
        </button>
        {entry.directory && expanded.has(entry.path) && rows(entry.path, depth + 1)}
      </div>
    ));
  };
  const indexedFiles = useMemo(() => Object.values(tree).flat().filter((entry) => !entry.directory && entry.name.toLowerCase().includes(query.toLowerCase())).slice(0, 100), [tree, query]);
  const onDraftFailure = useCallback(() => setDraftError(true), []);
  return <div className="code-app" onKeyDown={(event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") { event.preventDefault(); setSearchOpen(true); }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); if (active) void save(active); }
    if (event.key === "Escape") setSearchOpen(false);
  }}>
    {tabs.map((tab) => <DraftPersistence key={tab.path} tab={tab} onFailure={onDraftFailure} />)}
    <div className="code-menubar">
      <button title="Toggle explorer" onClick={() => setSidebar((value) => !value)}>{sidebar ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}</button>
      <button className={sidebarMode === "explorer" && sidebar ? "selected" : ""} title="Explorer" onClick={() => { setSidebar(true); setSidebarMode("explorer"); }}><FolderOpen size={16} /></button>
      <button className={sidebarMode === "git" && sidebar ? "selected" : ""} title="Source control" onClick={() => { setSidebar(true); setSidebarMode("git"); }}><GitBranch size={16} /></button>
      <Code2 size={15} className="code-brand-icon" /><strong>Code</strong>
      <span className="code-menubar-path">{root}</span>
      <button title="Save active file" disabled={!current?.loaded || current.saving || current.text === current.saved} onClick={() => current && void save(current.path)}><Save size={16} /></button>
      <button title="Quick open (⌘/Ctrl P)" onClick={() => setSearchOpen(true)}><Search size={16} /></button>
      <button title="Open terminal here" onClick={() => onTerminal(root)}><Terminal size={16} /></button>
    </div>
    <div className="code-body">
      {sidebar && <aside className="code-sidebar">{sidebarMode === "git" ? <GitPanel key={root} folder={root} onOpenFile={openFile} /> : <>
        <div className="code-sidebar-heading"><strong>EXPLORER</strong><span>
          <button title={`New file in ${targetFolder}`} onClick={() => void create(false)}><FilePlus2 size={15} /></button>
          <button title={`New folder in ${targetFolder}`} onClick={() => void create(true)}><FolderPlus size={15} /></button>
          <button title="Refresh explorer" onClick={() => { for (const path of expanded) void loadDirectory(path); }}><RefreshCw size={15} /></button>
        </span></div>
        <form className="code-root-form" onSubmit={(event) => {
          event.preventDefault();
          if (!rootInput.startsWith("/")) { setError("Use an absolute folder path."); return; }
          setRoot(rootInput.replace(/\/$/, "") || "/");
          setTargetFolder(rootInput.replace(/\/$/, "") || "/");
          setExpanded(new Set([rootInput.replace(/\/$/, "") || "/"]));
        }}><input aria-label="Workspace folder" value={rootInput} onChange={(event) => setRootInput(event.target.value)} title="Workspace folder · Enter to open" /></form>
        <div className="code-tree" role="tree">{tree[root] ? rows(root, 0) : <p>Loading files…</p>}</div>
      </>}</aside>}
      <section className="code-main">
        <div className="code-tabs" role="tablist" aria-label="Open files">{tabs.map((tab) => <button role="tab" aria-selected={active === tab.path} className={`code-tab ${active === tab.path ? "active" : ""}`} key={tab.path} onClick={() => setActive(tab.path)} title={tab.path}>
          <FileBadge path={tab.path} /><span>{nameOf(tab.path)}{tab.loaded && tab.text !== tab.saved ? " ●" : ""}</span><X size={13} onClick={(event) => { event.stopPropagation(); closeTab(tab.path); }} aria-label={`Close ${nameOf(tab.path)}`} />
        </button>)}</div>
        {current && <div className="code-breadcrumbs"><FolderOpen size={13} /><span>{current.path}</span></div>}
        {current?.error && <div className="code-error" role="alert">{current.error}<button onClick={() => reloadTab(current)}>Reload from disk</button></div>}
        {current?.notice && <div className="code-notice" role="status">{current.notice}<button onClick={() => updateTab(current.path, { notice: "" })} aria-label="Dismiss notice"><X size={14} /></button></div>}
        {draftError && <div className="code-error" role="alert">Local draft storage is unavailable. Save your file to keep changes.<button onClick={() => setDraftError(false)} aria-label="Dismiss warning"><X size={14} /></button></div>}
        {error && <div className="code-error" role="alert">{error}<button onClick={() => setError("")} aria-label="Dismiss error"><X size={14} /></button></div>}
        {tabs.filter((tab) => tab.loaded).map((tab) => <CodePane key={tab.path} tab={tab} active={active === tab.path} onChange={(text) => updateTab(tab.path, { text })} onSave={() => void save(tab.path)} />)}
        {current?.loaded ? null : <div className="code-welcome"><Code2 size={34} /><h3>{current ? current.error ? "Unable to open file" : "Opening file…" : "Ready to code"}</h3><p>{current ? current.path : "Choose a file in Explorer, or create one in your workspace."}</p><span>⌘/Ctrl P quick open · ⌘/Ctrl S save · ⌘/Ctrl F find</span></div>}
      </section>
    </div>
    <div className="code-status"><span>{root}</span><span>{current ? `${current.saving ? "Saving…" : current.loaded && current.text !== current.saved ? "Unsaved" : "Saved"} · ${codeExtension(current.path)} · UTF-8 · ${current.text.split("\n").length} lines` : "Browser-local Linux workspace"}</span></div>
    {searchOpen && <div className="code-palette-shade" onClick={() => setSearchOpen(false)}><div className="code-palette" onClick={(event) => event.stopPropagation()}><div className="code-palette-search"><Search size={17} /><input autoFocus placeholder="Quick open files in browsed folders…" value={query} onChange={(event) => setQuery(event.target.value)} /></div><div className="code-palette-results">{indexedFiles.map((entry) => <button key={entry.path} onClick={() => { openFile(entry.path); setSearchOpen(false); setQuery(""); }}><FileCode2 size={15} /><span>{entry.name}<small>{entry.path}</small></span></button>)}</div></div></div>}
  </div>;
}

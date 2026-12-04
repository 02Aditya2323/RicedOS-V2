import { useEffect, useRef, useState } from "react";
import type { Database, QueryExecResult } from "sql.js";
import { Database as DbIcon, FilePlus2, FolderOpen, Play, RotateCcw, Save, Sparkles, Table2 } from "lucide-react";
import { LinuxRuntime } from "../LinuxRuntime";
import { sqlEngine } from "../workspace/localAccount";
import { notify } from "../workspace/notifications";

const SAMPLE = `CREATE TABLE IF NOT EXISTS packages (name TEXT PRIMARY KEY, section TEXT, size_kb INTEGER, installed INTEGER);
INSERT OR REPLACE INTO packages VALUES
 ('bash','shells',6328,1),('python3.7','python',4448,1),('gcc-8','devel',25344,1),('vim','editors',2884,1),
 ('git','vcs',35560,0),('htop','utils',216,0),('neofetch','utils',360,0),('sqlite3','database',1572,0);
CREATE TABLE IF NOT EXISTS rices (name TEXT PRIMARY KEY, accent TEXT, blur INTEGER);
INSERT OR REPLACE INTO rices VALUES ('Tokyo Night','#7aa2f7',18),('Catppuccin','#cba6f7',22),('Gruvbox','#fabd2f',12);`;

interface Result { columns: string[]; rows: unknown[][]; message: string; ms: number }
const cell = (value: unknown) => value === null ? <i className="db-null">NULL</i>
  : value instanceof Uint8Array ? <i className="db-null">BLOB {value.length} B</i>
    : String(value);

/** SQLite compiled to WebAssembly, working directly on database files inside Linux. */
export function DatabaseApp({ path: initialPath, onTitle }: { path: string; onTitle: (title: string) => void }) {
  const runtime = LinuxRuntime.getInstance();
  const [path, setPath] = useState(initialPath.includes(".") ? initialPath : "");
  const [pathInput, setPathInput] = useState(initialPath.includes(".") ? initialPath : "/home/user/data.db");
  const [tables, setTables] = useState<{ name: string; rows: number }[]>([]);
  const [sql, setSql] = useState("SELECT name, type FROM sqlite_master ORDER BY name;");
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const db = useRef<Database | null>(null);

  const listTables = () => {
    if (!db.current) return;
    const names = db.current.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values.map((v) => String(v[0])) ?? [];
    setTables(names.map((name) => {
      try { return { name, rows: Number(db.current!.exec(`SELECT count(*) FROM "${name.replace(/"/g, '""')}"`)[0].values[0][0]) }; }
      catch { return { name, rows: -1 }; }
    }));
  };

  const open = async (target: string, create = false) => {
    setBusy(true);
    setError("");
    try {
      const SQL = await sqlEngine();
      let bytes: Uint8Array | undefined;
      if (!create) bytes = new Uint8Array(await (await runtime.download(target)).arrayBuffer());
      db.current?.close();
      db.current = bytes ? new SQL.Database(bytes) : new SQL.Database();
      db.current.exec("SELECT count(*) FROM sqlite_master"); // throws on a file that is not SQLite
      setPath(target);
      setPathInput(target);
      setDirty(create);
      setResults([]);
      onTitle(`${target.split("/").pop()} · SQLite Studio`);
      listTables();
      if (create) await save(target);
    } catch (e) {
      db.current = null;
      setTables([]);
      setError(e instanceof Error ? (/not a database|file is not/i.test(e.message) ? `${target} is not an SQLite database.` : e.message) : String(e));
    } finally { setBusy(false); }
  };
  useEffect(() => { if (path) void open(path); return () => db.current?.close(); }, []);

  const save = async (target = path) => {
    if (!db.current || !target) return;
    await runtime.saveBytes(target, db.current.export());
    setDirty(false);
  };

  const run = (text = sql) => {
    if (!db.current) { setError("Open or create a database first."); return; }
    setError("");
    const started = performance.now();
    try {
      const before = db.current.getRowsModified();
      const out: QueryExecResult[] = db.current.exec(text);
      const ms = performance.now() - started;
      const changed = db.current.getRowsModified() - before;
      const writes = /\b(insert|update|delete|create|drop|alter|replace)\b/i.test(text);
      setResults(out.length
        ? out.map((r) => ({ columns: r.columns, rows: r.values.slice(0, 1000), message: `${r.values.length} row${r.values.length === 1 ? "" : "s"}${r.values.length > 1000 ? " (first 1000 shown)" : ""}`, ms }))
        : [{ columns: [], rows: [], message: writes ? `OK · ${changed} row${changed === 1 ? "" : "s"} changed` : "OK", ms }]);
      if (writes) { setDirty(true); listTables(); }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div className="rapp db-app">
      <form className="rapp-toolbar" onSubmit={(e) => { e.preventDefault(); void open(pathInput); }}>
        <DbIcon size={15} className="db-mark" />
        <input value={pathInput} onChange={(e) => setPathInput(e.target.value)} spellCheck={false} aria-label="Database file in Linux" placeholder="/home/user/data.db" />
        <button type="submit" disabled={busy}><FolderOpen size={14} /> Open</button>
        <button type="button" disabled={busy} onClick={() => void open(pathInput, true)} title="Create an empty database at this path"><FilePlus2 size={14} /> New</button>
        <button type="button" disabled={!db.current || !dirty} onClick={() => void save().then(() => notify("Database saved", { tone: "success", body: path, duration: 2500 }), (e) => setError(String(e)))}><Save size={14} /> Save{dirty ? " •" : ""}</button>
      </form>
      <div className="db-body">
        <aside className="db-tables">
          <h4>Tables</h4>
          {tables.map((t) => (
            <button key={t.name} onClick={() => { const q = `SELECT * FROM "${t.name.replace(/"/g, '""')}" LIMIT 200;`; setSql(q); run(q); }}>
              <Table2 size={13} /><span>{t.name}</span><small>{t.rows >= 0 ? t.rows : ""}</small>
            </button>
          ))}
          {!tables.length && db.current && <p>No tables yet.</p>}
          {!db.current && <p>Open a <code>.db</code> file from Linux, or create one.</p>}
          {db.current && <button className="db-sample" onClick={() => { setSql(SAMPLE); run(SAMPLE); }}><Sparkles size={13} /> Add sample data</button>}
        </aside>
        <section className="db-main">
          <div className="db-editor">
            <textarea value={sql} onChange={(e) => setSql(e.target.value)} spellCheck={false} aria-label="SQL"
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); run(); } }} />
            <div className="db-editor-bar">
              <span>SQLite {db.current ? "· in-browser WebAssembly" : ""} · ⌘/Ctrl+Enter runs</span>
              <button onClick={() => { setSql(""); setResults([]); }} title="Clear"><RotateCcw size={13} /></button>
              <button className="primary" onClick={() => run()} disabled={!db.current}><Play size={13} /> Run</button>
            </div>
          </div>
          {error && <p className="app-error">{error}</p>}
          <div className="db-results">
            {results.map((r, i) => (
              <div key={i} className="db-result">
                <div className="db-result-meta">{r.message} · {r.ms.toFixed(1)} ms</div>
                {r.columns.length > 0 && (
                  <div className="db-grid-wrap">
                    <table className="db-grid">
                      <thead><tr>{r.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                      <tbody>{r.rows.map((row, j) => <tr key={j}>{row.map((v, k) => <td key={k}>{cell(v)}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

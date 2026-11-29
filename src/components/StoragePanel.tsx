import { useEffect, useRef, useState } from "react";
import { LinuxRuntime } from "../LinuxRuntime";
import { saveBlob } from "../workspace/download";
import {
  readStorageReport,
  requestPersistentStorage,
  type StorageReport,
} from "../workspace/storage";
import { listSnapshots, saveSnapshot, deleteSnapshot, type WorkspaceSnapshot } from "../workspace/snapshots";

const amount = (bytes?: number) =>
  bytes === undefined
    ? "Unavailable"
    : `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

export function StoragePanel() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const runtime = LinuxRuntime.getInstance();
  const [journal, setJournal] = useState(() => runtime.getJournal());
  const [stale, setStale] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshot[]>([]);
  const [snapshotPath, setSnapshotPath] = useState("/home/user");
  const [snapshotName, setSnapshotName] = useState("Workspace");
  const importRef = useRef<HTMLInputElement>(null);
  const refreshSnapshots = async () => setSnapshots(await listSnapshots());
  const refresh = async () => {
    const [storage, old] = await Promise.all([readStorageReport(), runtime.staleJournals().catch(() => [])]);
    setReport(storage);
    setStale(old);
    setJournal(runtime.getJournal());
  };
  useEffect(() => {
    const update = () => setJournal(runtime.getJournal());
    runtime.addEventListener("journal", update);
    return () => runtime.removeEventListener("journal", update);
  }, [runtime]);
  const saveNow = async () => {
    setBusy(true);
    try { await runtime.flushJournal(); setMessage("All Linux changes are saved in this browser."); }
    finally { setBusy(false); await refresh(); }
  };
  const factoryReset = async () => {
    if (!confirm("Reset Linux to the original image?\n\nEvery file you created or changed in the Linux root (including /home/user) is deleted from this browser. Download a home backup first if you need it.")) return;
    setBusy(true);
    setMessage("Resetting Linux…");
    await runtime.resetSystem();
  };
  const removeStale = async (name: string) => {
    if (!confirm(`Delete the saved changes from an earlier system image (${name})?`)) return;
    await runtime.deleteJournal(name);
    await refresh();
  };
  useEffect(() => {
    void refresh();
    void refreshSnapshots().catch((error) => setMessage(`Snapshots unavailable: ${error instanceof Error ? error.message : String(error)}`));
  }, []);
  const askForPersistence = async () => {
    setBusy(true);
    setMessage("");
    const result = await requestPersistentStorage();
    await refresh();
    setMessage(
      result === true
        ? "Persistent storage is enabled for this site."
        : result === false
          ? "The browser did not grant persistent storage. Your files still persist normally, but browser eviction remains possible."
          : "This browser does not offer a persistent-storage request here.",
    );
    setBusy(false);
  };
  const backupHome = async () => {
    setBusy(true);
    setMessage(
      "Creating a local archive of /home/user. Do not edit files until it finishes.",
    );
    try {
      const blob =
        await LinuxRuntime.getInstance().archiveDirectory("/home/user");
      saveBlob(
        blob,
        `RicedOS-home-${new Date().toISOString().slice(0, 10)}.tar.gz`,
      );
      setMessage(
        "The home-folder backup is ready in your browser downloads. Keep a copy outside this browser profile.",
      );
    } catch (error) {
      setMessage(
        `Backup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  const createSnapshot = async () => {
    if (!snapshotName.trim()) { setMessage("Enter a snapshot name."); return; }
    setBusy(true);
    setMessage(`Archiving ${snapshotPath} in this browser…`);
    try {
      const archive = await LinuxRuntime.getInstance().archiveDirectory(snapshotPath.trim());
      await saveSnapshot(snapshotName.trim().slice(0, 60), snapshotPath.trim(), archive);
      await refreshSnapshots();
      setMessage("Snapshot saved locally. Download a copy to protect it from browser data removal.");
    } catch (error) { setMessage(`Snapshot failed: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setBusy(false); await refresh(); }
  };
  const restore = async (archive: Blob, name: string) => {
    setBusy(true);
    setMessage("Restoring into a new folder in /home/user/Restored. Existing files stay untouched…");
    try {
      const label = name.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(0, 60) || "project";
      const folder = await LinuxRuntime.getInstance().restoreArchive(archive, label);
      setMessage(`Restored to ${folder}. Open it in Files or Code.`);
    } catch (error) { setMessage(`Restore failed: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setBusy(false); await refresh(); }
  };
  const removeSnapshot = async (snapshot: WorkspaceSnapshot) => {
    if (!confirm(`Delete the local snapshot “${snapshot.name}”? Download it first if you need a copy.`)) return;
    setBusy(true);
    try { await deleteSnapshot(snapshot.id); await refreshSnapshots(); setMessage("Snapshot deleted from this browser."); }
    catch (error) { setMessage(`Delete failed: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setBusy(false); }
  };
  return (
    <section className="storage-panel" aria-label="Local data safety">
      <div className="storage-panel-heading">
        <h4>Local data safety</h4>
        <span>Files stay on this device</span>
      </div>
      <div className="storage-metrics">
        <div>
          <span>Linux changes</span>
          <strong className={journal.error ? "" : "storage-granted"}>
            {journal.error ? "Not saved" : journal.pending ? "Saving…" : journal.lastSavedAt ? `Saved ${new Date(journal.lastSavedAt).toLocaleTimeString()}` : "No changes yet"}
          </strong>
        </div>
        <div>
          <span>Changed files kept</span>
          <strong>{journal.files} · {amount(journal.savedBytes)}</strong>
        </div>
        <div>
          <span>Browser protection</span>
          <strong
            className={
              report?.persistence === "granted" ? "storage-granted" : ""
            }
          >
            {report?.persistence === "granted"
              ? "Persistent"
              : report?.persistence === "best-effort"
                ? "Best effort"
                : report
                  ? "Unavailable"
                  : "Checking…"}
          </strong>
        </div>
        <div>
          <span>Origin storage used</span>
          <strong>{amount(report?.usage)}</strong>
        </div>
        <div>
          <span>Estimated allowance</span>
          <strong>{amount(report?.quota)}</strong>
        </div>
      </div>
      {journal.error && <p className="app-error">{journal.error}</p>}
      <p>
        The base Debian image stays on the server and loads file by file. Only
        what you change (the inode table and the bodies of changed files) is
        journaled to IndexedDB, in one atomic write a moment after each change,
        so a reload or a closed tab keeps your work. Clearing site data, using
        another browser profile, or changing the site address does not carry it over.
      </p>
      <div className="storage-actions">
        <button disabled={busy} onClick={() => void askForPersistence()}>
          Request persistent storage
        </button>
        <button disabled={busy} onClick={() => void backupHome()}>
          Download home backup
        </button>
        <button disabled={busy} onClick={() => void saveNow()}>
          Save now
        </button>
        <button disabled={busy} onClick={() => void refresh()}>
          Refresh status
        </button>
        <button disabled={busy} className="danger" onClick={() => void factoryReset()}>
          Reset Linux to original image
        </button>
      </div>
      {stale.length > 0 && <div className="snapshot-list">{stale.map((name) => <div className="snapshot-row" key={name}>
        <div><strong>Changes from an earlier system image</strong><small>{name} · kept after the base image was rebuilt</small></div>
        <button disabled={busy} onClick={() => void removeStale(name)}>Delete</button>
      </div>)}</div>}
      <p className="storage-note">
        The backup contains /home/user, including hidden files. It does not
        include package changes elsewhere in Linux or desktop media settings.
        Persistent storage reduces automatic eviction risk; it does not prevent
        manual deletion of site data.
      </p>
      <div className="snapshot-section">
        <div className="storage-panel-heading"><h4>Project snapshots</h4><span>{snapshots.length} saved locally</span></div>
        <p>Capture a folder under /home/user. Pause writes while archiving for a consistent copy. Restoring creates a separate folder, so it never overwrites your current work.</p>
        <div className="snapshot-fields">
          <label>Folder <input value={snapshotPath} onChange={(event) => setSnapshotPath(event.target.value)} spellCheck={false} /></label>
          <label>Name <input value={snapshotName} onChange={(event) => setSnapshotName(event.target.value)} maxLength={60} /></label>
        </div>
        <div className="storage-actions">
          <button disabled={busy} onClick={() => void createSnapshot()}>Create snapshot</button>
          <button disabled={busy} onClick={() => importRef.current?.click()}>Restore archive from computer</button>
          <input ref={importRef} type="file" accept=".tar.gz,.tgz,application/gzip" hidden onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void restore(file, file.name.replace(/\.(tar\.gz|tgz)$/i, ""));
          }} />
        </div>
        <div className="snapshot-list">{snapshots.map((snapshot) => <div className="snapshot-row" key={snapshot.id}>
          <div><strong>{snapshot.name}</strong><small>{snapshot.path} · {new Date(snapshot.created).toLocaleString()} · {amount(snapshot.size)}</small></div>
          <button disabled={busy} onClick={() => void restore(snapshot.archive, snapshot.name)}>Restore</button>
          <button disabled={busy} onClick={() => saveBlob(snapshot.archive, `RicedOS-${snapshot.name.replace(/[^A-Za-z0-9._-]/g, "-")}.tar.gz`)}>Download</button>
          <button disabled={busy} onClick={() => void removeSnapshot(snapshot)}>Delete</button>
        </div>)}</div>
      </div>
      {message && (
        <p className="storage-message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

import { useEffect, useRef, useState } from "react";
import { Archive, Download, FolderArchive, HardDriveDownload, RotateCcw, Save, ShieldCheck, Upload } from "lucide-react";
import { LinuxRuntime } from "../../LinuxRuntime";
import { saveBlob } from "../../workspace/download";
import { readStorageReport, requestPersistentStorage, type StorageReport } from "../../workspace/storage";
import { deleteSnapshot, listSnapshots, saveSnapshot, type WorkspaceSnapshot } from "../../workspace/snapshots";
import { Button, Group, Message, Page, Row } from "./ui";

const amount = (bytes?: number) => bytes === undefined ? "—" : bytes < 1048576 ? `${(bytes / 1024).toFixed(0)} KB` : bytes < 1073741824 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1073741824).toFixed(2)} GB`;

export function StoragePage() {
  const runtime = LinuxRuntime.getInstance();
  const [report, setReport] = useState<StorageReport | null>(null);
  const [journal, setJournal] = useState(() => runtime.getJournal());
  const [stale, setStale] = useState<string[]>([]);
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshot[]>([]);
  const [snapshotPath, setSnapshotPath] = useState("/home/user");
  const [snapshotName, setSnapshotName] = useState("Workspace");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" | "success" }>({ text: "", tone: "info" });
  const machineInput = useRef<HTMLInputElement>(null);
  const archiveInput = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    const [storage, old] = await Promise.all([readStorageReport(), runtime.staleJournals().catch(() => [])]);
    setReport(storage);
    setStale(old);
    setJournal(runtime.getJournal());
  };
  useEffect(() => {
    void refresh();
    void listSnapshots().then(setSnapshots).catch(() => undefined);
    const update = () => setJournal(runtime.getJournal());
    runtime.addEventListener("journal", update);
    return () => runtime.removeEventListener("journal", update);
  }, [runtime]);

  /** Run a task with a busy state and a result line. */
  const task = async (start: string, job: () => Promise<string | void>) => {
    setBusy(true);
    setMessage({ text: start, tone: "info" });
    try {
      const done = await job();
      setMessage({ text: done || "", tone: "success" });
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : String(error), tone: "error" }); }
    finally { setBusy(false); void refresh(); }
  };
  const stamp = () => new Date().toISOString().slice(0, 10);

  const saved = journal.error ? "Not saved" : journal.pending ? "Saving…" : journal.lastSavedAt ? `Saved at ${new Date(journal.lastSavedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "No changes yet";
  const used = report?.usage ?? 0, quota = report?.quota ?? 0;

  return (
    <Page title="Storage" subtitle="The Debian image streams from the server and never changes. Everything you change in Linux is saved in this browser, a moment after each change.">
      <div className="st-storage-meter">
        <div className="st-storage-bar"><i style={{ width: quota ? `${Math.max(1, Math.min(100, (used / quota) * 100))}%` : "0%" }} /></div>
        <div className="st-storage-legend">
          <span><b>{amount(report?.usage)}</b> used by RicedOS in this browser</span>
          <span>{quota ? `${amount(quota)} available to this site` : ""}</span>
        </div>
      </div>
      <Message text={journal.error} tone="error" />

      <Group title="Saving" footer="Clearing site data, another browser profile or another web address starts from the clean image. Export a machine file to keep everything.">
        <Row label="Linux changes" detail={saved} icon={Save} tint="#22c55e">
          <Button disabled={busy} onClick={() => void task("Saving…", async () => { await runtime.flushJournal(); return "Every Linux change is saved."; })}>Save now</Button>
        </Row>
        <Row label="Files kept" detail="Created or changed since the clean image"><span className="st-value">{journal.files} · {amount(journal.savedBytes)}</span></Row>
        <Row label="Protection" detail={report?.persistence === "granted" ? "The browser will not evict this site's data on its own" : "Best effort: the browser may clear it when the disk is full"} icon={ShieldCheck} tint="#38bdf8">
          {report?.persistence !== "granted" && <Button disabled={busy} onClick={() => void task("Asking the browser…", async () => {
            const result = await requestPersistentStorage();
            return result === true ? "Persistent storage granted." : result === false ? "The browser declined. Your files still save normally." : "This browser does not offer persistent storage.";
          })}>Request</Button>}
        </Row>
      </Group>

      <Group title="Move or back up" footer="A machine file holds every change: files, settings and installed packages. A home backup is a .tar.gz of /home/user only.">
        <Row label="Export machine" detail="Everything, as one .ricedos file" icon={HardDriveDownload} tint="#a78bfa">
          <Button disabled={busy} onClick={() => void task("Packing your Linux…", async () => {
            const blob = await runtime.exportMachine();
            saveBlob(blob, `RicedOS-machine-${stamp()}.ricedos`);
            return `Machine file ready (${amount(blob.size)}). Import it in RicedOS on any browser or computer.`;
          })}><Download size={13} /> Export</Button>
        </Row>
        <Row label="Import machine" detail="Replaces this browser's Linux, then reloads" icon={Upload} tint="#a78bfa">
          <Button disabled={busy} onClick={() => machineInput.current?.click()}>Choose file…</Button>
        </Row>
        <Row label="Home backup" detail="/home/user as .tar.gz" icon={FolderArchive} tint="#f59e0b">
          <Button disabled={busy} onClick={() => void task("Archiving /home/user…", async () => {
            saveBlob(await runtime.archiveDirectory("/home/user"), `RicedOS-home-${stamp()}.tar.gz`);
            return "Home backup downloaded.";
          })}><Download size={13} /> Download</Button>
        </Row>
        <Row label="Restore an archive" detail="Unpacks into /home/user/Restored; never overwrites" icon={Archive} tint="#f59e0b">
          <Button disabled={busy} onClick={() => archiveInput.current?.click()}>Choose .tar.gz…</Button>
        </Row>
      </Group>
      <input ref={machineInput} type="file" accept=".ricedos,application/gzip" hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file || !confirm(`Replace this browser's Linux with ${file.name}?\n\nEvery change saved here is replaced by the machine in the file, then RicedOS reloads.`)) return;
        void task("Importing the machine…", async () => {
          const result = await runtime.importMachine(file);
          setTimeout(() => location.reload(), 800);
          return `Imported ${result.files} files (${amount(result.bytes)}). Reloading…`;
        });
      }} />
      <input ref={archiveInput} type="file" accept=".tar.gz,.tgz,application/gzip" hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void task("Restoring…", async () => `Restored to ${await runtime.restoreArchive(file, file.name.replace(/\.(tar\.gz|tgz)$/i, "").replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 60) || "archive")}.`);
      }} />

      <Group title="Snapshots" footer="A snapshot is a copy of one folder kept in this browser. Restoring creates a separate folder.">
        <Row label="Folder" stacked>
          <div className="st-inline-form">
            <input className="st-input" value={snapshotPath} onChange={(e) => setSnapshotPath(e.target.value)} spellCheck={false} aria-label="Folder to snapshot" />
            <input className="st-input narrow" value={snapshotName} onChange={(e) => setSnapshotName(e.target.value)} maxLength={60} aria-label="Snapshot name" placeholder="Name" />
            <Button kind="primary" disabled={busy || !snapshotName.trim()} onClick={() => void task(`Archiving ${snapshotPath}…`, async () => {
              await saveSnapshot(snapshotName.trim().slice(0, 60), snapshotPath.trim(), await runtime.archiveDirectory(snapshotPath.trim()));
              setSnapshots(await listSnapshots());
              return "Snapshot saved in this browser.";
            })}>Take snapshot</Button>
          </div>
        </Row>
        {snapshots.map((snapshot) => (
          <Row key={snapshot.id} label={snapshot.name} detail={`${snapshot.path} · ${new Date(snapshot.created).toLocaleString()} · ${amount(snapshot.size)}`}>
            <div className="st-button-row">
              <Button disabled={busy} onClick={() => void task("Restoring…", async () => `Restored to ${await runtime.restoreArchive(snapshot.archive, snapshot.name.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 60) || "snapshot")}.`)}>Restore</Button>
              <Button disabled={busy} onClick={() => saveBlob(snapshot.archive, `RicedOS-${snapshot.name.replace(/[^A-Za-z0-9._-]/g, "-")}.tar.gz`)}><Download size={13} /></Button>
              <Button disabled={busy} kind="danger" onClick={() => {
                if (!confirm(`Delete the snapshot “${snapshot.name}”?`)) return;
                void task("Deleting…", async () => { await deleteSnapshot(snapshot.id); setSnapshots(await listSnapshots()); return "Snapshot deleted."; });
              }}>Delete</Button>
            </div>
          </Row>
        ))}
      </Group>

      <Group title="Reset" className="danger">
        {stale.map((name) => (
          <Row key={name} label="Changes from an earlier image" detail={`${name} · kept after the base image was rebuilt`}>
            <Button kind="danger" disabled={busy} onClick={() => { if (confirm(`Delete ${name}?`)) void task("Deleting…", async () => { await runtime.deleteJournal(name); return "Deleted."; }); }}>Delete</Button>
          </Row>
        ))}
        <Row label="Reset desktop settings" detail="Wallpaper, theme and layout go back to the defaults. Linux is not touched.">
          <Button onClick={() => {
            Object.keys(localStorage).filter((key) => key.startsWith("weblinux_")).forEach((key) => localStorage.removeItem(key));
            location.reload();
          }}><RotateCcw size={13} /> Reset</Button>
        </Row>
        <Row label="Reset Linux" detail="Deletes every change saved in this browser and starts from the clean image.">
          <Button kind="danger" disabled={busy} onClick={() => {
            if (!confirm("Reset Linux to the original image?\n\nEvery file you created or changed (including /home/user) and every installed package is deleted from this browser. Export a machine file first if you need it.")) return;
            void task("Resetting Linux…", async () => { await runtime.resetSystem(); return "Reset."; });
          }}>Reset Linux…</Button>
        </Row>
      </Group>
      <Message text={message.text} tone={message.tone} />
    </Page>
  );
}

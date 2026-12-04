import { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { RicedLogo } from "../AppIcon";
import { PumpkinMark } from "./HauntedLayer";
import { LinuxRuntime } from "../../LinuxRuntime";

type Step = { label: string; stage: number };
const STEPS: Step[] = [
  { label: "Started local session", stage: 0 },
  { label: "Verified boot assets (SHA-256)", stage: 1 },
  { label: "Loaded v86: x86 PC emulator with WebAssembly JIT", stage: 2 },
  { label: "RESTORE", stage: 3 },
  { label: "Booted Linux 6.8 and mounted Debian over virtio-9p", stage: 4 },
  { label: "Started the RicedOS agent: PTYs over virtio-console", stage: 4 },
  { label: "Reached target Linux workspace", stage: 5 },
];
const DONE = 5;
const stageOf = (status: string) =>
  status === "Linux running" ? 5
    : status.startsWith("Booting") ? 4
      : status.startsWith("Restoring") ? 3
        : status.startsWith("Loading the v86") ? 2
          : 1;
const kernelTime = /^\[\s*\d+\.\d+\]\s?/;

/** A systemd-style boot log, with the real kernel console scrolling underneath. */
export function BootScreen({ status, username, haunted = false }: { status: string; username: string; haunted?: boolean }) {
  const failed = status.startsWith("Linux failed");
  const reached = useRef(0);
  reached.current = Math.max(reached.current, stageOf(status));
  const stage = failed ? reached.current : stageOf(status);
  const [hidden, setHidden] = useState(stage === DONE);
  const [leaving, setLeaving] = useState(false);
  const started = useRef(performance.now());
  const [times, setTimes] = useState<Record<number, number>>({});
  const [elapsed, setElapsed] = useState(0);
  const [kernel, setKernel] = useState<string[]>(() => LinuxRuntime.getInstance().getBootLog().slice(-7));
  const journal = LinuxRuntime.getInstance().getJournal();

  useEffect(() => {
    const runtime = LinuxRuntime.getInstance();
    let frame = 0;
    const update = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setKernel(runtime.getBootLog().filter((line) => line.trim() && !line.includes("RISE_SHELL_READY")).slice(-7));
      });
    };
    runtime.addEventListener("bootlog", update);
    return () => { runtime.removeEventListener("bootlog", update); cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => {
    const t = (performance.now() - started.current) / 1000;
    setTimes((old) => {
      const next = { ...old };
      for (let s = 0; s <= stage; s++) if (next[s] === undefined) next[s] = t;
      return next;
    });
    if (stage === DONE) {
      setLeaving(true);
      const timer = setTimeout(() => setHidden(true), 900);
      return () => clearTimeout(timer);
    }
  }, [stage]);
  useEffect(() => {
    if (stage === DONE || failed) return;
    const timer = setInterval(() => setElapsed((performance.now() - started.current) / 1000), 200);
    return () => clearInterval(timer);
  }, [stage, failed]);

  const finishedAt = (s: number) => times[s === 0 ? 0 : Math.min(s + 1, DONE)] ?? times[s] ?? 0;
  if (hidden) return null;
  return (
    <div className={`boot-screen ${leaving ? "leaving" : ""}`} role="status" aria-live="polite">
      <div className="boot-card">
        <div className="boot-brand">
          {haunted ? <PumpkinMark size={40} className="boot-logo" /> : <RicedLogo size={36} className="boot-logo" />}
          <div>
            <strong>RicedOS</strong>
            <span>Linux on an emulated x86 PC · running in your browser</span>
            {haunted && <small className="boot-whisper">Raising a real Linux kernel from the dead…</small>}
          </div>
        </div>
        <div className="boot-log">
          {STEPS.map((step, i) => {
            const done = stage > step.stage || (stage === DONE && step.stage === DONE) || step.stage === 0;
            const current = !done && step.stage === stage;
            if (!done && !current) return null;
            const state = failed && current ? "FAIL" : done ? " OK " : "....";
            return (
              <div key={i} className="boot-line">
                <span className="boot-time">[{(done ? finishedAt(step.stage) : elapsed).toFixed(3).padStart(8, " ")}]</span>
                <span className={`boot-state ${failed && current ? "fail" : done ? "ok" : "wait"}`}>[{state}]</span>
                <span>
                  {step.label === "RESTORE"
                    ? journal.restored ? "Restored your saved Linux changes from IndexedDB" : "Opened a fresh Linux workspace; changes save to IndexedDB"
                    : step.label}
                  {step.stage === 0 ? ` as ${username}` : ""}
                </span>
              </div>
            );
          })}
          {failed && <div className="boot-line boot-error">{status}</div>}
        </div>
        {kernel.length > 0 && stage >= 4 && (
          <div className="boot-kernel" aria-hidden>
            {kernel.map((line, i) => <div key={`${i}-${line}`}>{line.replace(kernelTime, "")}</div>)}
          </div>
        )}
        <div className="boot-progress">
          <div style={{ width: `${failed ? 100 : [6, 18, 34, 46, 75, 100][stage]}%` }} className={failed ? "fail" : ""} />
        </div>
        <div className="boot-actions">
          {failed ? (
            <button onClick={() => location.reload()}><RotateCw size={14} /> Reload</button>
          ) : (
            <span>The Debian root streams file by file; only what Linux opens is downloaded.</span>
          )}
          <button className="ghost" onClick={() => setHidden(true)}>
            {failed ? "Open desktop anyway" : "Skip to desktop"}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Check, RotateCw, TerminalSquare, X } from "lucide-react";
import { RicedLogo } from "../AppIcon";
import { PumpkinMark } from "./HauntedLayer";
import "../../styles/boot.css";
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
const RING = 2 * Math.PI * 34;
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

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
  const percent = failed ? 100 : [6, 18, 34, 46, 75, 100][stage];
  return (
    <div className={`boot-screen ${leaving ? "leaving" : ""} ${failed ? "failed" : ""}`} role="status" aria-live="polite">
      <div className="boot-card">
        <div className="boot-brand">
          <div className="boot-emblem" aria-hidden>
            <svg className="boot-ring" viewBox="0 0 80 80">
              <circle cx="40" cy="40" r="34" className="track" />
              <circle cx="40" cy="40" r="34" className="fill" strokeDasharray={RING} strokeDashoffset={RING * (1 - percent / 100)} />
            </svg>
            {haunted ? <PumpkinMark size={38} className="boot-logo" /> : <RicedLogo size={34} className="boot-logo" />}
          </div>
          <div className="boot-title">
            <strong>RicedOS</strong>
            <span>Linux on an emulated x86 PC · running in your browser</span>
            {haunted && <small className="boot-whisper">Raising a real Linux kernel from the dead…</small>}
          </div>
          <div className="boot-elapsed" title="Time since this boot started">
            <span>{failed ? "Stopped" : stage === DONE ? "Ready" : "Booting"}</span>
            <strong>{clock(stage === DONE ? finishedAt(DONE) : elapsed)}</strong>
          </div>
        </div>

        <ol className="boot-steps">
          {STEPS.map((step, i) => {
            const done = stage > step.stage || (stage === DONE && step.stage === DONE) || step.stage === 0;
            const current = !done && step.stage === stage;
            const state = failed && current ? "fail" : done ? "ok" : current ? "wait" : "todo";
            const label = step.label === "RESTORE"
              ? journal.restored ? "Restored your saved Linux changes from IndexedDB" : "Opened a fresh Linux workspace; changes save to IndexedDB"
              : step.label;
            return (
              <li key={i} className={`boot-step ${state}`}>
                <span className="boot-dot" aria-hidden>
                  {state === "ok" ? <Check size={11} strokeWidth={3} /> : state === "fail" ? <X size={11} strokeWidth={3} /> : null}
                </span>
                <span className="boot-label">{label}{step.stage === 0 ? ` as ${username}` : ""}</span>
                <span className="boot-time">{done ? `${finishedAt(step.stage).toFixed(1)} s` : current ? "…" : ""}</span>
              </li>
            );
          })}
        </ol>
        {failed && <div className="boot-error">{status}</div>}

        <div className={`boot-kernel ${kernel.length > 0 && stage >= 4 ? "on" : ""}`} aria-hidden>
          <div className="boot-kernel-head"><TerminalSquare size={12} /> kernel console · ttyS0</div>
          {(kernel.length ? kernel : ["Waiting for the kernel…"]).map((line, i) => <div key={`${i}-${line}`}>{line.replace(kernelTime, "")}</div>)}
        </div>

        <div className="boot-progress" aria-hidden>
          <div style={{ width: `${percent}%` }} className={failed ? "fail" : ""} />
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

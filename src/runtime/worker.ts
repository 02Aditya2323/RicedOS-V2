/// <reference lib="webworker" />
// The machine worker: v86 runs here, on its own thread, so desktop rendering never
// slows Linux down and a busy guest never makes the desktop stutter.
import { MachineHost } from "./host";
import type { AgentSession } from "./agent";
import type { FromWorker, SpawnOptions, ToWorker } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;
const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, transfer);

const host = new MachineHost({
  files: (kind, paths) => post({ type: "files", kind, paths }),
});
const machine = host.machine;

// ---- Mirrored state for the desktop's synchronous getters ----------------------
let stateQueued = false;
const pushState = () => {
  if (stateQueued) return;
  stateQueued = true;
  queueMicrotask(() => { stateQueued = false; post({ type: "state", diagnostics: host.diagnostics() }); });
};
machine.addEventListener("status", pushState);
machine.addEventListener("network", pushState);
machine.journal.onStatus = pushState;
machine.addEventListener("agent-restart", () => post({ type: "agent-restart" }));
machine.addEventListener("guest-event", (event) => post({ type: "guest-event", event: (event as CustomEvent).detail }));
let logBatch: string[] = [];
machine.addEventListener("bootlog", (event) => {
  if (!logBatch.length) setTimeout(() => { post({ type: "bootlog", lines: logBatch }); logBatch = []; }, 50);
  logBatch.push((event as CustomEvent<string>).detail);
});
setInterval(() => {
  if (machine.phase !== "ready") return;
  post({ type: "activity", activity: { cpuBusyMs: machine.sampleCpu(), diskBusyMs: machine.diskBusyNow(), diskLatencyMs: machine.diskLatencyMs, diskBusy: machine.diskBusyNow() > machine.diskBusyMs } });
}, 1000);
setInterval(() => { if (machine.phase === "ready") pushState(); }, 5000);

// ---- Serial rescue console ----------------------------------------------------------
let unwatchSerial: (() => void) | null = null;

// ---- Terminals -----------------------------------------------------------------------
const sessions = new Map<number, AgentSession>();
async function openTerminal(key: number, options: SpawnOptions) {
  try {
    const agent = await waitForAgent();
    const session = agent.open({ ...options, cwd: host.validDirectory(options.cwd), user: options.user ?? "user" });
    sessions.set(key, session);
    session.onOpen = ({ pid }) => post({ type: "tty-open", key, pid });
    session.onData = (bytes) => post({ type: "tty-data", key, data: bytes }, [bytes.buffer]);
    session.onExit = (info) => { sessions.delete(key); post({ type: "tty-exit", key, info: { status: info.status, error: info.error } }); };
  } catch (error) {
    post({ type: "tty-exit", key, info: { status: 127, error: error instanceof Error ? error.message : String(error) } });
  }
}
function waitForAgent() {
  return new Promise<NonNullable<typeof machine.agent>>((resolve, reject) => {
    const check = () => {
      if (machine.phase === "ready" && machine.agent) { machine.removeEventListener("status", check); resolve(machine.agent); }
      else if (machine.phase === "failed") { machine.removeEventListener("status", check); reject(new Error(machine.error || "Linux failed to start.")); }
    };
    machine.addEventListener("status", check);
    check();
  });
}

// ---- RPC ---------------------------------------------------------------------------------
type Method = (...args: never[]) => unknown;
self.onmessage = async (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  switch (message.type) {
    case "tty-open": void openTerminal(message.key, message.options); return;
    case "tty-input": sessions.get(message.key)?.write(message.data); return;
    case "tty-resize": sessions.get(message.key)?.resize(message.cols, message.rows); return;
    case "tty-close": sessions.get(message.key)?.close(); sessions.delete(message.key); return;
    case "serial-input": machine.sendSerial(message.data); return;
    case "serial-watch":
      unwatchSerial?.();
      if (message.on) {
        const off = machine.onSerial((bytes) => post({ type: "serial", data: bytes }));
        unwatchSerial = () => { off(); };
      } else unwatchSerial = null;
      return;
    case "call": {
      const { id, method, args } = message;
      try {
        const fn = (host as unknown as Record<string, Method>)[method];
        if (typeof fn !== "function" || method.startsWith("_")) throw new Error(`Unknown machine method ${method}`);
        const value = await fn.apply(host, args as never[]);
        const transfer = value instanceof Uint8Array ? [value.buffer] : [];
        post({ type: "result", id, ok: true, value }, transfer);
      } catch (error) {
        post({ type: "result", id, ok: false, error: error instanceof Error ? error.message : String(error) });
      }
      pushState();
    }
  }
};

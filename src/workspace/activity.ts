import { useSyncExternalStore } from "react";
import { LinuxRuntime } from "../LinuxRuntime";

export interface ActivitySample {
  cpu: number; // 0–100, share of the interval the guest CPU was busy
  disk: number; // 0–100, share of the interval the guest disk was busy
}
export interface ActivityState {
  samples: ActivitySample[];
  cpu: number;
  disk: number;
  latencyMs: number | null;
}

const HISTORY = 60;
const INTERVAL = 1000;
let state: ActivityState = {
  samples: Array.from({ length: HISTORY }, () => ({ cpu: 0, disk: 0 })),
  cpu: 0,
  disk: 0,
  latencyMs: null,
};
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let last: { at: number; cpu: number; disk: number } | undefined;

function sample() {
  const runtime = LinuxRuntime.getInstance();
  if (!runtime.isReady()) return;
  const a = runtime.getActivity();
  const now = performance.now();
  if (last) {
    const span = Math.max(1, now - last.at);
    const pct = (value: number) => Math.max(0, Math.min(100, Math.round((value / span) * 100)));
    const next = { cpu: pct(a.cpuBusyMs - last.cpu), disk: pct(a.diskBusyMs - last.disk) };
    state = {
      samples: [...state.samples.slice(1 - HISTORY), next],
      cpu: next.cpu,
      disk: next.disk,
      latencyMs: a.diskLatencyMs,
    };
    listeners.forEach((listener) => listener());
  }
  last = { at: now, cpu: a.cpuBusyMs, disk: a.diskBusyMs };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // One shared sampler runs only while something on screen is listening.
  if (!timer) timer = setInterval(sample, INTERVAL);
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
      last = undefined;
    }
  };
}

export function useActivity() {
  return useSyncExternalStore(subscribe, () => state);
}

/** SVG path for a sparkline of values in 0–100. */
export function sparkPath(values: number[], width: number, height: number, area = false) {
  if (!values.length) return "";
  const step = width / Math.max(1, values.length - 1);
  const y = (v: number) => height - (v / 100) * (height - 1) - 0.5;
  const line = values.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return area ? `${line}L${width},${height}L0,${height}Z` : line;
}

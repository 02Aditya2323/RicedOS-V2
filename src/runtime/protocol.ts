// Messages between the desktop (main thread) and the machine worker.
import type { FileEntry } from "./fs";
import type { JournalStatus } from "./journal";
import type { GuestPort, NetworkConfig, Phase } from "./machine";
import type { GuestRequest, GuestResponse } from "./http";
import type { NetStatus } from "./net";

export interface TextFile { text: string; revision: string; path?: string; readOnly?: boolean }
export interface GitChange { status: string; path: string; oldPath?: string }
export interface GitStatus { root: string; branch: string; entries: GitChange[]; truncated: boolean; authorName: string; authorEmail: string }
export interface GuestProcess { pid: number; started: string; ppid: number; state: string; command: string; cpuSeconds: number; rssBytes: number; user?: string; kernel?: boolean }
export interface SystemInfo {
  kernel: string; machine: string; hostname: string; uptime: number; load: number[];
  memTotal: number; memAvailable: number; cpuTotal: number; cpuIdle: number; cpuModel: string;
  diskTotal: number; diskFree: number; distro: string;
}
export interface Activity { cpuBusyMs: number; diskBusyMs: number; diskLatencyMs: number | null; diskBusy: boolean }
export interface Diagnostics {
  phase: Phase; status: string; error: string; timings: Record<string, number>; bootAssetBytes: number;
  memoryMB: number; bootedAt: number; journal: JournalStatus & { name: string };
  agentBytesIn: number; agentBytesOut: number; sessions: number; dirtyBytes: number; ninePReads: number;
  fetches: { count: number; bytes: number; totalMs: number; beforeReady: number; cacheHits: number; unique: number };
  network: NetStatus;
}
export interface BootOptions { memoryMB: number; network: NetworkConfig }
export interface SpawnOptions { cols: number; rows: number; cwd: string; user?: string; command?: string[] }
export interface ExitInfo { status: number; error?: string }

/** main -> worker */
export type ToWorker =
  | { type: "call"; id: number; method: string; args: unknown[] }
  | { type: "tty-open"; key: number; options: SpawnOptions }
  | { type: "tty-input"; key: number; data: Uint8Array }
  | { type: "tty-resize"; key: number; cols: number; rows: number }
  | { type: "tty-close"; key: number }
  | { type: "serial-input"; data: string }
  | { type: "serial-watch"; on: boolean };

/** worker -> main */
export type FromWorker =
  | { type: "result"; id: number; ok: true; value: unknown }
  | { type: "result"; id: number; ok: false; error: string }
  | { type: "state"; diagnostics: Diagnostics }
  | { type: "bootlog"; lines: string[] }
  | { type: "files"; kind: "structure" | "content"; paths: string[] }
  | { type: "activity"; activity: Activity }
  | { type: "agent-restart" }
  | { type: "tty-open"; key: number; pid: number }
  | { type: "tty-data"; key: number; data: Uint8Array }
  | { type: "tty-exit"; key: number; info: ExitInfo }
  | { type: "serial"; data: Uint8Array }
  | { type: "guest-event"; event: GuestEvent };

/** Messages Linux sends on its own: listening ports, `ricedos` commands. */
export type GuestEvent =
  | { type: "ports"; ports: GuestPort[] }
  | { type: "cli"; id: number; uid: number; request: { cmd: string; cwd: string; args: string[]; stdin?: string } };

export type { FileEntry, NetStatus, GuestPort, GuestRequest, GuestResponse };

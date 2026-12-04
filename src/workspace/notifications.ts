import { useSyncExternalStore } from "react";

export type NoticeTone = "info" | "success" | "warning" | "error";
export interface Notice {
  id: number;
  title: string;
  body?: string;
  tone: NoticeTone;
  time: number;
  read: boolean;
  /** Toasts disappear from the screen but stay in the notification center. */
  toast: boolean;
  /** One button, for example "Open preview". */
  action?: { label: string; run: () => void };
}

let notices: Notice[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const emit = () => listeners.forEach((listener) => listener());
const MAX_HISTORY = 50;

export function notify(
  title: string,
  options: { body?: string; tone?: NoticeTone; duration?: number; action?: Notice["action"] } = {},
) {
  const id = nextId++;
  const tone = options.tone ?? "info";
  notices = [
    { id, title, body: options.body, tone, time: Date.now(), read: false, toast: true, action: options.action },
    ...notices,
  ].slice(0, MAX_HISTORY);
  emit();
  const duration = options.duration ?? (tone === "error" || options.action ? 9000 : 4500);
  timers.set(id, setTimeout(() => dismissToast(id), duration));
  return id;
}

export function dismissToast(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  notices = notices.map((n) => (n.id === id ? { ...n, toast: false } : n));
  emit();
}

export function markAllRead() {
  notices = notices.map((n) => ({ ...n, read: true, toast: false }));
  emit();
}

export function clearNotices() {
  timers.forEach(clearTimeout);
  timers.clear();
  notices = [];
  emit();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useNotices() {
  return useSyncExternalStore(subscribe, () => notices);
}

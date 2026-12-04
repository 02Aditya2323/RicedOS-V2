import { CheckCircle2, Info, TriangleAlert, XCircle, X, BellOff } from "lucide-react";
import {
  clearNotices,
  dismissToast,
  useNotices,
  type NoticeTone,
} from "../../workspace/notifications";

const ICONS: Record<NoticeTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  error: XCircle,
};

const ago = (time: number) => {
  const s = Math.round((Date.now() - time) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

export function Toasts() {
  const notices = useNotices().filter((n) => n.toast).slice(0, 4);
  return (
    <div className="toast-stack" aria-live="polite">
      {notices.map((n) => {
        const Icon = ICONS[n.tone];
        return (
          <div key={n.id} className={`toast tone-${n.tone}`} role={n.tone === "error" ? "alert" : "status"}>
            <Icon size={18} className="toast-icon" />
            <div>
              <strong>{n.title}</strong>
              {n.body && <p>{n.body}</p>}
              {n.action && <button className="toast-action" onClick={() => { dismissToast(n.id); n.action!.run(); }}>{n.action.label}</button>}
            </div>
            <button aria-label="Dismiss" onClick={() => dismissToast(n.id)}>
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function NotificationCenter({ onClose }: { onClose: () => void }) {
  const notices = useNotices();
  const now = new Date();
  return (
    <div className="notification-center" role="dialog" aria-label="Notifications" onPointerDown={(e) => e.stopPropagation()}>
      <div className="nc-calendar">
        <span>{now.toLocaleDateString([], { weekday: "long" })}</span>
        <strong>{now.toLocaleDateString([], { month: "long", day: "numeric" })}</strong>
        <MiniCalendar date={now} />
      </div>
      <div className="nc-head">
        <strong>Notifications</strong>
        {notices.length > 0 && (
          <button onClick={clearNotices}>Clear all</button>
        )}
      </div>
      <div className="nc-list">
        {notices.length === 0 && (
          <div className="nc-empty">
            <BellOff size={22} />
            <span>You're all caught up</span>
          </div>
        )}
        {notices.map((n) => {
          const Icon = ICONS[n.tone];
          return (
            <div key={n.id} className={`nc-item tone-${n.tone}`}>
              <Icon size={16} className="toast-icon" />
              <div>
                <strong>{n.title}</strong>
                {n.body && <p>{n.body}</p>}
                {n.action && <button className="toast-action" onClick={() => { n.action!.run(); onClose(); }}>{n.action.label}</button>}
              </div>
              <time>{ago(n.time)}</time>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MiniCalendar({ date }: { date: Date }) {
  const year = date.getFullYear(),
    month = date.getMonth();
  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [
    ...Array.from({ length: first }, () => 0),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  return (
    <div className="mini-calendar">
      {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
        <span key={`h${i}`} className="mc-head">{d}</span>
      ))}
      {cells.map((d, i) => (
        <span key={i} className={d === date.getDate() ? "mc-today" : d ? "" : "mc-blank"}>
          {d || ""}
        </span>
      ))}
    </div>
  );
}

import type { CSSProperties } from "react";

/** Bat silhouette, drawn in currentColor. */
export function BatGlyph({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size * 0.5} viewBox="-26 -10 52 26" aria-hidden="true">
      <path fill="currentColor" d="M0 0c-6-8-15-11-24-9 5 3 7 7 6 11-6-3-12-3-17 0 5 2 8 6 8 11 6-5 15-6 21-2 3-4 6-6 6-11 0 5 3 7 6 11 6-4 15-3 21 2 0-5 3-9 8-11-5-3-11-3-17 0-1-4 1-8 6-11-9-2-18 1-24 9z" />
    </svg>
  );
}

/** Jack-o'-lantern mark, used for the brand while the Haunted rice is on. */
export function PumpkinMark({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 7.5c0-2.4 1.1-4 3.2-4.8" fill="none" stroke="#5b7a1e" strokeWidth="2.2" strokeLinecap="round" />
      <ellipse cx="10.4" cy="18" rx="7" ry="9.5" fill="currentColor" opacity=".78" />
      <ellipse cx="21.6" cy="18" rx="7" ry="9.5" fill="currentColor" opacity=".78" />
      <ellipse cx="16" cy="17.6" rx="7.6" ry="10.4" fill="currentColor" />
      <path fill="#1a0b05" d="M9.2 15.6l2.9-3.6 2.9 3.6zM17 15.6l2.9-3.6 2.9 3.6zM9.4 20.3c3.6 3.2 9.6 3.2 13.2 0l-1.3 3.2-1.8-1.5-1.7 2-1.8-2-1.8 2-1.7-2-1.8 1.5z" />
    </svg>
  );
}

const BATS = [
  { top: "14%", size: 26, duration: 19, delay: -3 },
  { top: "22%", size: 18, duration: 24, delay: -11 },
  { top: "9%", size: 14, duration: 28, delay: -19 },
  { top: "31%", size: 21, duration: 22, delay: -7 },
];
const EMBERS = Array.from({ length: 14 }, (_, i) => ({
  left: `${(i * 37 + 11) % 100}%`,
  duration: 9 + ((i * 7) % 8),
  delay: -((i * 13) % 17),
  drift: `${((i % 5) - 2) * 18}px`,
  size: 2 + (i % 3),
}));

/**
 * Moving layer over the Haunted wallpaper: bats crossing the sky, drifting fog and
 * rising embers. Only transforms and opacity animate. styles/haunted.css hides it on the
 * performance graphics level and stops it under prefers-reduced-motion.
 */
export function HauntedLayer() {
  return (
    <div className="haunted-layer" aria-hidden="true">
      <div className="haunted-fog one" />
      <div className="haunted-fog two" />
      {BATS.map((bat, i) => (
        <span
          key={i}
          className="haunted-bat"
          style={{ top: bat.top, animationDuration: `${bat.duration}s`, animationDelay: `${bat.delay}s` } as CSSProperties}
        >
          <BatGlyph size={bat.size} />
        </span>
      ))}
      {EMBERS.map((e, i) => (
        <i
          key={i}
          className="haunted-ember"
          style={{ left: e.left, width: e.size, height: e.size, animationDuration: `${e.duration}s`, animationDelay: `${e.delay}s`, ["--drift" as string]: e.drift } as CSSProperties}
        />
      ))}
    </div>
  );
}

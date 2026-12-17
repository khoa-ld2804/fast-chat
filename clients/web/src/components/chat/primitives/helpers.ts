/* Pure chat helpers and shared emoji set (no JSX, no state). */
import type { PresenceState, Tone } from "./types";

/** Shared lightweight emoji set for composer inserts and message reactions. */
export const EMOJI = [
  "👍", "🎉", "❤️", "😂", "🔥", "👀", "✅", "🙌",
  "💡", "🚀", "🤔", "👏", "😄", "✨", "📌", "🎯",
  "☕", "🧠", "🛠️", "📎", "💬", "🙏", "🫡", "😅",
] as const;


/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

/** Muted, palette-reactive identity wash. Never uses raw colors. */
const toneWash: Record<Tone, string> = {
  accent: "color-mix(in oklab, var(--accent) 15%, var(--surface-3))",
  success: "color-mix(in oklab, var(--success) 15%, var(--surface-3))",
  warning: "color-mix(in oklab, var(--warning) 16%, var(--surface-3))",
  danger: "color-mix(in oklab, var(--danger) 13%, var(--surface-3))",
  neutral: "var(--surface-3)",
};

export function toneWashOf(tone: Tone | undefined): string {
  return toneWash[tone ?? "neutral"];
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

const presenceLabelMap: Record<PresenceState, string> = {
  online: "Online",
  idle: "Away",
  dnd: "Do not disturb",
  offline: "Offline",
};

export function presenceLabel(presence: PresenceState): string {
  return presenceLabelMap[presence];
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Parses "9:41 AM" / "21:05" into minutes since midnight. */
export function parseClock(label: string): number | null {
  const m = label.trim().match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const suffix = m[3]?.toUpperCase();
  if (suffix) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (suffix === "PM" ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function clockNow(): string {
  const d = new Date();
  let h = d.getHours();
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, "0")} ${suffix}`;
}

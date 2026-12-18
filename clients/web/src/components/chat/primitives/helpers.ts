/* Pure chat helpers and shared emoji set (no JSX, no state). */
import type { PresenceState, Tone } from "./types";
import type { ChatAttachment } from "./types";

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

/** Accepted attachment size ceiling for the preview composer (25 MB). */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** Builds an optimistic attachment descriptor from a picked/dropped/pasted file. */
export function attachmentFromFile(
  file: { name: string; type?: string; size: number },
  id = `att-local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
): ChatAttachment {
  const isImage = (file.type ?? "").startsWith("image/");
  const isAudio = (file.type ?? "").startsWith("audio/");
  const kind = isImage ? "image" : isAudio ? "voice" : "file";
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toUpperCase().slice(0, 5) : "FILE";
  return {
    id,
    kind,
    name: file.name,
    meta: `${ext} · ${formatBytes(file.size)}`,
    status: "pending",
    progress: 0,
    sizeBytes: file.size,
    contentType: file.type || undefined,
  };
}

/** True when a file is a safe candidate for the mock upload queue. */
export function isAttachmentAllowed(file: { size: number }): boolean {
  return file.size >= 0 && file.size <= MAX_ATTACHMENT_BYTES;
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


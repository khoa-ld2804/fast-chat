import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar as UiAvatar, type AvatarPresence } from "~/components/ui/Avatar";
import { IconButton as UiIconButton } from "~/components/ui/IconButton";
import { Spinner as UiSpinner } from "~/components/ui/Spinner";
import { Switch as UiSwitch } from "~/components/ui/Switch";
import { Toast as UiToast } from "~/components/ui/Toast";
import { cx } from "~/components/ui/cx";

export { cx };
export { Kbd } from "~/components/ui/Kbd";

/* ------------------------------------------------------------------ */
/* View-model types (the only shapes chat components know about)       */
/* ------------------------------------------------------------------ */

export type IconName = Parameters<typeof Icon>[0]["name"];

export type PresenceState = "online" | "idle" | "dnd" | "offline";

export type Tone = "accent" | "success" | "warning" | "danger" | "neutral";

export interface ChatUser {
  id: string;
  name: string;
  handle?: string;
  role?: string;
  presence: PresenceState;
  statusNote?: string;
  tone?: Tone;
}

export interface ChatAttachment {
  id: string;
  kind: "image" | "file" | "voice";
  name: string;
  meta?: string;
  duration?: string;
}

/** Shared lightweight emoji set for composer inserts and message reactions. */
export const EMOJI = [
  "👍", "🎉", "❤️", "😂", "🔥", "👀", "✅", "🙌",
  "💡", "🚀", "🤔", "👏", "😄", "✨", "📌", "🎯",
  "☕", "🧠", "🛠️", "📎", "💬", "🙏", "🫡", "😅",
] as const;

export interface ChatReaction {
  emoji: string;
  count: number;
  mine?: boolean;
}

export interface ChatReplyRef {
  author: string;
  text: string;
}

export interface ChatThreadRef {
  count: number;
  lastAt: string;
  unread?: boolean;
  participantIds?: string[];
}

export interface ChatMessage {
  id: string;
  authorId: string;
  time: string;
  day?: string;
  text: string;
  edited?: boolean;
  deleted?: boolean;
  pending?: boolean;
  failed?: boolean;
  replyTo?: ChatReplyRef | null;
  attachments?: ChatAttachment[];
  reactions?: ChatReaction[];
  thread?: ChatThreadRef | null;
  pinned?: boolean;
}

export type ChatRoomKind = "text" | "voice" | "dm";

export interface ChatRoom {
  id: string;
  name: string;
  kind: ChatRoomKind;
  topic?: string;
  unread?: number;
  mentions?: number;
  muted?: boolean;
  userId?: string;
  memberCount?: number;
  memberIds?: string[];
}

export interface ChatCategory {
  id: string;
  label: string;
  rooms: ChatRoom[];
}

export interface ChatWorkspace {
  id: string;
  name: string;
  initials: string;
  tone: Tone;
  unread?: boolean;
}

export interface ChatThreadSummaryView {
  id: string;
  parentId: string;
  roomId: string;
  roomName: string;
  title: string;
  authorId: string;
  lastReplyAuthorId: string;
  count: number;
  lastAt: string;
  unread?: boolean;
  snippet: string;
}

export interface ChatSearchResultView {
  id: string;
  roomId: string;
  roomLabel: string;
  authorId: string;
  text: string;
  time: string;
}

export type SearchScope = "all" | "messages" | "files";

export interface ChatVoiceParticipant {
  user: ChatUser;
  muted?: boolean;
}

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

/* ------------------------------------------------------------------ */
/* Presentational primitives                                           */

/* ------------------------------------------------------------------ */
/* Presentational primitives — thin adapters over components/ui/*       */
/* ------------------------------------------------------------------ */

export interface AvatarProps {
  name: string;
  tone?: Tone;
  size?: number;
  presence?: PresenceState;
  presenceRing?: string;
  class?: string;
}

const chatPresence: Record<PresenceState, AvatarPresence> = {
  online: "online",
  idle: "away",
  dnd: "busy",
  offline: "offline",
};

export const Avatar = component$<AvatarProps>((props) => (
  <UiAvatar
    name={props.name}
    tone={props.tone}
    size={props.size ?? 34}
    presence={props.presence ? chatPresence[props.presence] : undefined}
    presenceRing={props.presenceRing ?? "ring-[var(--surface-0)]"}
    class={props.class}
  />
));

export const PresenceDot = ({ presence, class: cls }: { presence: PresenceState; class?: string }) => (
  <span
    class={cx(
      "inline-block size-1.5 shrink-0 rounded-full",
      presence === "online" && "bg-[var(--success)]",
      presence === "idle" && "bg-[var(--warning)]",
      presence === "dnd" && "bg-[var(--danger)]",
      presence === "offline" && "bg-[var(--text-tertiary)]",
      cls,
    )}
    title={presenceLabel(presence)}
  />
);

export interface IconButtonProps {
  name: IconName;
  label: string;
  size?: number;
  active?: boolean;
  danger?: boolean;
  class?: string;
  onClick$?: QRL<() => void>;
}

export const IconButton = component$<IconButtonProps>((props) => {
  const { name, label, size = 16, active, danger, class: cls, onClick$ } = props;
  return (
    <UiIconButton
      label={label}
      size="sm"
      active={active}
      variant={danger ? "danger" : "ghost"}
      class={cls}
      onClick$={onClick$}
    >
      <Icon name={name} size={size} />
    </UiIconButton>
  );
});

export const Spinner = ({ class: cls }: { class?: string }) => <UiSpinner size="xs" class={cls} />;

/** Lightweight inline formatting: `code`, @mentions, #channels, links. */
export const RichText = ({ text, onAccent }: { text: string; onAccent?: boolean }) => {
  const parts = text.split(/(`[^`]+`|@[A-Za-z0-9_.-]+|#[a-z0-9][a-z0-9-]*|https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={i}
              class={
                onAccent
                  ? "rounded-[var(--radius-sm)] border border-current/25 bg-transparent px-1 py-px font-mono text-[0.86em]"
                  : "rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1 py-px font-mono text-[0.86em] text-[var(--text-primary)]"
              }
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith("@") && part.length > 1) {
          return (
            <span
              key={i}
              class={
                onAccent
                  ? "font-medium underline decoration-current/40 underline-offset-[3px]"
                  : "font-medium text-[var(--text-primary)] underline decoration-[var(--accent-border)] underline-offset-[3px]"
              }
            >
              {part}
            </span>
          );
        }
        if (part.startsWith("#") && part.length > 1) {
          return (
            <span key={i} class={onAccent ? "font-medium" : "font-medium text-[var(--accent-text)]"}>
              {part}
            </span>
          );
        }
        if (/^https?:\/\//.test(part)) {
          return (
            <a
              key={i}
              href={part}
              target="_blank"
              rel="noreferrer"
              class={
                onAccent
                  ? "underline decoration-current/40 underline-offset-2 hover:decoration-current"
                  : "underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)]"
              }
            >
              {part}
            </a>
          );
        }
        return part;
      })}
    </>
  );
};

export interface SwitchProps {
  checked: boolean;
  label: string;
  onChange$: QRL<() => void>;
}

export const Switch = component$<SwitchProps>((props) => (
  <UiSwitch
    checked={props.checked}
    size="xs"
    aria-label={props.label}
    onChange$={() => props.onChange$()}
  />
));

export const Toast = component$<{
  message: string;
  contained?: boolean;
  onDismiss$?: QRL<() => void>;
  class?: string;
}>((props) => (
  <div
    class={cx(
      "pointer-events-none z-[70] w-[min(360px,calc(100vw-2rem))]",
      props.contained
        ? "absolute right-6 bottom-6 max-md:right-4 max-md:bottom-[92px]"
        : "fixed right-6 bottom-6 max-md:right-4 max-md:bottom-[92px]",
      props.class,
    )}
  >
    <UiToast
      tone="success"
      icon="check"
      title={props.message}
      dismissible={Boolean(props.onDismiss$)}
      onDismiss$={props.onDismiss$}
    />
  </div>
));

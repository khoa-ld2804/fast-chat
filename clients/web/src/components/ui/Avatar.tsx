import { component$ } from "@qwik.dev/core";
import { cx } from "./cx";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";
export type AvatarPresence = "online" | "away" | "busy" | "offline";

export interface AvatarProps {
  name: string;
  /** Identity color (data, not a style token). Text falls back to the accent token. */
  color?: string;
  size?: AvatarSize;
  presence?: AvatarPresence;
  /** Adds a surface-colored ring so stacked avatars separate cleanly. */
  ring?: boolean;
  class?: string;
}

const sizes: Record<AvatarSize, string> = {
  xs: "h-5 w-5 text-[9px]",
  sm: "h-6 w-6 text-[10px]",
  md: "h-8 w-8 text-[11.5px]",
  lg: "h-10 w-10 text-[13px]",
  xl: "h-16 w-16 text-[20px]",
};

const dotSizes: Record<AvatarSize, string> = {
  xs: "h-1.5 w-1.5",
  sm: "h-2 w-2",
  md: "h-2.5 w-2.5",
  lg: "h-2.5 w-2.5",
  xl: "h-3.5 w-3.5",
};

const presenceTone: Record<AvatarPresence, string> = {
  online: "bg-[var(--success)]",
  away: "bg-[var(--warning)]",
  busy: "bg-[var(--danger)]",
  offline: "bg-[var(--text-tertiary)]",
};

const presenceLabel: Record<AvatarPresence, string> = {
  online: "Online",
  away: "Away",
  busy: "Do not disturb",
  offline: "Offline",
};

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]?.[0] ?? "";
  if (words.length === 1) return first.toUpperCase();
  const last = words[words.length - 1]?.[0] ?? "";
  return (first + last).toUpperCase();
}

/** Initials avatar with an optional presence dot. */
export const Avatar = component$<AvatarProps>((props) => {
  const size = props.size ?? "md";
  const label = props.presence ? `${props.name} · ${presenceLabel[props.presence]}` : props.name;
  const identityColor = props.color;
  return (
    <span
      role="img"
      aria-label={label}
      title={props.presence ? presenceLabel[props.presence] : undefined}
      class={cx(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full font-display font-bold leading-none tracking-[0.01em]",
        sizes[size],
        !identityColor && "bg-[var(--accent-soft)] text-[var(--accent-text)]",
        !identityColor && !props.ring && "ring-1 ring-inset ring-[var(--accent-border)]",
        props.ring && "ring-2 ring-[var(--surface-1)]",
        props.class,
      )}
      style={
        identityColor
          ? {
              backgroundColor: `color-mix(in srgb, ${identityColor} 20%, var(--surface-1))`,
              color: `color-mix(in srgb, ${identityColor} 65%, var(--text-primary))`,
            }
          : undefined
      }
    >
      <span aria-hidden="true">{initialsOf(props.name)}</span>
      {props.presence ? (
        <span
          aria-hidden="true"
          class={cx(
            "absolute right-0 bottom-0 translate-x-[18%] translate-y-[18%] rounded-full ring-2 ring-[var(--surface-1)]",
            dotSizes[size],
            presenceTone[props.presence],
          )}
        />
      ) : null}
    </span>
  );
});

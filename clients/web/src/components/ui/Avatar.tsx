import { component$ } from "@qwik.dev/core";
import { cx } from "./cx";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";
export type AvatarPresence = "online" | "away" | "busy" | "offline";
export type AvatarTone = "accent" | "success" | "warning" | "danger" | "neutral";

export interface AvatarProps {
  name: string;
  /** Identity color (data, not a style token). Text falls back to the accent token. */
  color?: string;
  /** Muted token wash for initials when no explicit identity color is supplied. */
  tone?: AvatarTone;
  size?: AvatarSize | number;
  presence?: AvatarPresence;
  /** Surface ring color class for the presence dot. */
  presenceRing?: string;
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

const toneWash: Record<AvatarTone, string> = {
  accent: "color-mix(in oklab, var(--accent) 15%, var(--surface-3))",
  success: "color-mix(in oklab, var(--success) 15%, var(--surface-3))",
  warning: "color-mix(in oklab, var(--warning) 16%, var(--surface-3))",
  danger: "color-mix(in oklab, var(--danger) 13%, var(--surface-3))",
  neutral: "var(--surface-3)",
};

function sizeToken(size: AvatarSize | number): AvatarSize {
  if (typeof size === "number") return size >= 56 ? "xl" : size >= 36 ? "lg" : size >= 28 ? "md" : size >= 22 ? "sm" : "xs";
  return size;
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]?.[0] ?? "";
  if (words.length === 1) return first.toUpperCase();
  const last = words[words.length - 1]?.[0] ?? "";
  return (first + last).toUpperCase();
}

/** Initials avatar with an optional presence dot. Numeric sizes are supported for chat rows. */
export const Avatar = component$<AvatarProps>((props) => {
  const px = typeof props.size === "number" ? props.size : undefined;
  const size = sizeToken(props.size ?? "md");
  const label = props.presence ? `${props.name}, ${presenceLabel[props.presence]}` : props.name;
  const identityColor = props.color;
  const wash = props.tone ? toneWash[props.tone] : undefined;
  return (
    <span
      role="img"
      aria-label={label}
      title={props.presence ? presenceLabel[props.presence] : undefined}
      class={cx(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full font-display font-bold leading-none tracking-[0.01em]",
        !px && sizes[size],
        !identityColor && !wash && "bg-[var(--accent-soft)] text-[var(--accent-text)]",
        !identityColor && !wash && !props.ring && "ring-1 ring-inset ring-[var(--accent-border)]",
        !identityColor && wash && "text-[var(--text-primary)] ring-1 ring-inset ring-[var(--border-subtle)]",
        props.ring && "ring-2 ring-[var(--surface-1)]",
        props.class,
      )}
      style={
        px
          ? {
              width: `${px}px`,
              height: `${px}px`,
              fontSize: `${Math.max(10, Math.round(px * 0.36))}px`,
              ...(wash ? { backgroundColor: wash } : {}),
              ...(identityColor
                ? {
                    backgroundColor: `color-mix(in srgb, ${identityColor} 20%, var(--surface-1))`,
                    color: `color-mix(in srgb, ${identityColor} 65%, var(--text-primary))`,
                  }
                : {}),
            }
          : wash
            ? { backgroundColor: wash }
            : identityColor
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
            "absolute -bottom-0.5 -right-0.5 rounded-full ring-2",
            dotSizes[size],
            props.presenceRing ?? "ring-[var(--surface-1)]",
            presenceTone[props.presence],
          )}
        />
      ) : null}
    </span>
  );
});

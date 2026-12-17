import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { cx } from "./cx";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

export interface BadgeProps {
  tone?: BadgeTone;
  /** Show a leading status dot in the current text color. */
  dot?: boolean;
  class?: string;
  children?: JSXChildren;
}

const tones: Record<BadgeTone, string> = {
  neutral: "bg-[var(--surface-2)] text-[var(--text-secondary)]",
  accent: "bg-[var(--accent-soft)] text-[var(--accent-text)]",
  success: "bg-[var(--success-soft)] text-[var(--success)]",
  warning: "bg-[var(--warning-soft)] text-[var(--warning)]",
  danger: "bg-[var(--danger-soft)] text-[var(--danger)]",
};

/** Compact status badge. */
export const Badge = component$<BadgeProps>((props) => (
  <span
    class={cx(
      "inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none",
      tones[props.tone ?? "neutral"],
      props.class,
    )}
  >
    {props.dot ? <span aria-hidden="true" class="h-1.5 w-1.5 shrink-0 rounded-full bg-current" /> : null}
    <Slot />
  </span>
));

export interface CountBadgeProps {
  count: number;
  /** Cap displayed value, e.g. 99 renders "99+". Defaults to 99. */
  max?: number;
  /** Neutral tone for muted channels. */
  muted?: boolean;
  label?: string;
  class?: string;
}

/** Unread counter badge. Renders nothing when `count` is zero or negative. */
export const CountBadge = component$<CountBadgeProps>((props) => {
  if (props.count <= 0) return null;
  const max = props.max ?? 99;
  const text = props.count > max ? `${max}+` : String(props.count);
  return (
    <span
      aria-label={props.label ?? `${props.count} unread`}
      class={cx(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums",
        props.muted
          ? "bg-[var(--surface-2)] text-[var(--text-tertiary)]"
          : "bg-[var(--accent)] text-[var(--text-on-accent)]",
        props.class,
      )}
    >
      {text}
    </span>
  );
});

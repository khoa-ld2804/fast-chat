import { component$ } from "@qwik.dev/core";
import { cx } from "./cx";

export type ProgressBarTone = "accent" | "success" | "warning" | "danger";
export type ProgressBarSize = "xs" | "sm" | "md" | "lg";

export interface ProgressBarProps {
  /** Progress from 0 to 100 (clamped). */
  value: number;
  tone?: ProgressBarTone;
  size?: ProgressBarSize;
  /** Accessible label. Omit for decorative bars (aria-hidden). */
  label?: string;
  /** Track color: surface-2 (canonical), surface-3 for inset rows, or accent tint. */
  track?: "default" | "muted" | "accent";
  /** Edge-to-edge bars can opt out of the rounded capsule ends. */
  rounded?: "full" | "none";
  class?: string;
}

const sizes: Record<ProgressBarSize, string> = {
  xs: "h-[2px]",
  sm: "h-[3px]",
  md: "h-1",
  lg: "h-1.5",
};

const fillTones: Record<ProgressBarTone, string> = {
  accent: "bg-[var(--accent)]",
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-[var(--danger)]",
};

const tracks: Record<NonNullable<ProgressBarProps["track"]>, string> = {
  default: "bg-[var(--surface-2)]",
  muted: "bg-[var(--surface-3)]",
  accent: "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]",
};

/** Rounded progress bar with semantic tones and accessible progressbar semantics. */
export const ProgressBar = component$<ProgressBarProps>((props) => {
  const pct = Math.max(0, Math.min(100, Math.round(props.value)));
  const labelled = Boolean(props.label);
  return (
    <div
      role={labelled ? "progressbar" : undefined}
      aria-hidden={labelled ? undefined : "true"}
      aria-label={props.label}
      aria-valuemin={labelled ? 0 : undefined}
      aria-valuemax={labelled ? 100 : undefined}
      aria-valuenow={labelled ? pct : undefined}
      class={cx(
        "w-full overflow-hidden",
        props.rounded === "none" ? "rounded-none" : "rounded-full",
        sizes[props.size ?? "lg"],
        tracks[props.track ?? "default"],
        props.class,
      )}
    >
      <div
        class={cx(
          "h-full transition-[width] duration-150",
          props.rounded === "none" ? "rounded-none" : "rounded-full",
          fillTones[props.tone ?? "accent"],
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
});

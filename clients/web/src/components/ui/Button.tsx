import { Slot, component$, type JSXChildren, type QRL } from "@qwik.dev/core";
import { Spinner } from "./Spinner";
import { cx, focusRing } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "subtle" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  type?: "button" | "submit" | "reset";
  class?: string;
  children?: JSXChildren;
  onClick$?: QRL<() => void>;
  "aria-label"?: string;
}

const base =
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-md)] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)] hover:bg-[var(--accent-hover)] active:brightness-95",
  secondary:
    "border border-[var(--border-strong)] bg-[var(--surface-1)] text-[var(--text-primary)] shadow-[var(--shadow-1)] hover:bg-[var(--surface-2)] active:bg-[var(--surface-3)]",
  subtle:
    "bg-[var(--surface-2)] text-[var(--text-primary)] hover:bg-[var(--surface-3)] active:bg-[var(--surface-3)]",
  ghost:
    "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] active:bg-[var(--surface-3)]",
  danger:
    "bg-[var(--danger-solid,var(--danger))] text-[var(--danger-fg,var(--text-on-accent))] shadow-[var(--shadow-1)] hover:brightness-95 active:brightness-90",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-[13px]",
  md: "h-9 px-3.5 text-[13px]",
  lg: "h-10 px-4 text-[14px]",
};

/** Text button with five tones and three heights: 32, 36 and 40px. */
export const Button = component$<ButtonProps>((props) => {
  const { onClick$ } = props;
  const busy = props.loading === true;
  return (
    <button
      type={props.type ?? "button"}
      disabled={props.disabled || busy}
      aria-busy={busy ? "true" : undefined}
      aria-label={props["aria-label"]}
      onClick$={() => onClick$?.()}
      class={cx(
        base,
        focusRing,
        variants[props.variant ?? "primary"],
        sizes[props.size ?? "md"],
        props.fullWidth && "w-full",
        props.class,
      )}
    >
      {busy ? <Spinner size="sm" /> : null}
      <span class={cx("inline-flex items-center gap-1.5", busy && "opacity-90")}><Slot /></span>
    </button>
  );
});

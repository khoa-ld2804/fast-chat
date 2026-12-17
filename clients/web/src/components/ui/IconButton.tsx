import { Slot, component$, type JSXChildren, type QRL } from "@qwik.dev/core";
import { cx, focusRing } from "./cx";

export type IconButtonVariant = "ghost" | "subtle" | "danger";
export type IconButtonSize = "sm" | "md";

export interface IconButtonProps {
  /** Required accessible name — icon buttons have no visible text. */
  label: string;
  title?: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  /** Toggled-on state (background switches to accent soft). */
  active?: boolean;
  disabled?: boolean;
  class?: string;
  children?: JSXChildren;
  onClick$?: QRL<() => void>;
}

const variants: Record<IconButtonVariant, string> = {
  ghost:
    "border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] active:bg-[var(--surface-3)]",
  subtle:
    "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] shadow-[var(--shadow-1)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
  danger: "border-transparent text-[var(--danger)] hover:bg-[var(--danger-soft)]",
};

const activeTone =
  "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]";

const sizes: Record<IconButtonSize, string> = {
  sm: "h-8 w-8",
  md: "h-9 w-9",
};

/** Square icon-only button. Pass the icon as children. */
export const IconButton = component$<IconButtonProps>((props) => {
  const { onClick$ } = props;
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.title ?? props.label}
      aria-pressed={props.active === undefined ? undefined : props.active}
      disabled={props.disabled}
      onClick$={() => onClick$?.()}
      class={cx(
        "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-md)] border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40",
        focusRing,
        props.active ? activeTone : variants[props.variant ?? "ghost"],
        sizes[props.size ?? "md"],
        props.class,
      )}
    >
      <Slot />
    </button>
  );
});

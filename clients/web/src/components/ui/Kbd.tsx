import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { cx } from "./cx";

export type KbdSize = "sm" | "md";

export interface KbdProps {
  size?: KbdSize;
  class?: string;
  children?: JSXChildren;
}

const sizes: Record<KbdSize, string> = {
  sm: "h-5 min-w-5 px-1.5 text-[11px]",
  md: "h-6 min-w-6 px-1.5 text-[11.5px]",
};

/** Single key cap. */
export const Kbd = component$<KbdProps>((props) => (
  <kbd
    class={cx(
      "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] font-mono font-medium leading-none text-[var(--text-secondary)] shadow-[inset_0_-1px_0_var(--border-subtle)]",
      sizes[props.size ?? "sm"],
      props.class,
    )}
  >
    <Slot />
  </kbd>
));

export interface KbdGroupProps {
  keys: string[];
  size?: KbdSize;
  class?: string;
}

/** Row of key caps, for example ["⌘", "K"]. */
export const KbdGroup = component$<KbdGroupProps>((props) => (
  <span class={cx("inline-flex items-center gap-1", props.class)}>
    {props.keys.map((key) => (
      <Kbd key={key} size={props.size}>
        {key}
      </Kbd>
    ))}
  </span>
));

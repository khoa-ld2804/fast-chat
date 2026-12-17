import { component$ } from "@qwik.dev/core";
import { cx } from "./cx";

export type SpinnerSize = "xs" | "sm" | "md" | "lg";

export interface SpinnerProps {
  size?: SpinnerSize;
  /** Screen-reader status text. */
  label?: string;
  class?: string;
}

const sizes: Record<SpinnerSize, string> = {
  xs: "h-3 w-3 border-[1.5px]",
  sm: "h-4 w-4 border-2",
  md: "h-5 w-5 border-2",
  lg: "h-7 w-7 border-[2.5px]",
};

/** Indeterminate spinner. Inherits `currentColor`, so it reads correctly inside any button or badge. */
export const Spinner = component$<SpinnerProps>((props) => (
  <span role="status" class="inline-flex shrink-0 items-center justify-center align-middle">
    <span
      aria-hidden="true"
      class={cx(
        "inline-block animate-spin rounded-full border-current border-t-transparent motion-reduce:animate-none",
        sizes[props.size ?? "md"],
        props.class,
      )}
    />
    <span class="sr-only">{props.label ?? "Loading"}</span>
  </span>
));

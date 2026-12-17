import { component$ } from "@qwik.dev/core";
import { cx } from "./cx";

export interface SkeletonProps {
  rounded?: "sm" | "md" | "lg" | "full";
  class?: string;
}

const roundedMap: Record<NonNullable<SkeletonProps["rounded"]>, string> = {
  sm: "rounded-[var(--radius-sm)]",
  md: "rounded-[var(--radius-md)]",
  lg: "rounded-[var(--radius-lg)]",
  full: "rounded-full",
};

/** Placeholder block. Size it with `class` (for example `h-3.5 w-40`). Decorative only. */
export const Skeleton = component$<SkeletonProps>((props) => (
  <span
    aria-hidden="true"
    class={cx(
      "block animate-pulse bg-[var(--surface-3)] motion-reduce:animate-none",
      roundedMap[props.rounded ?? "md"],
      props.class,
    )}
  />
));

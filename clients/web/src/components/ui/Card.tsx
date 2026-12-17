import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { cx } from "./cx";

export type CardVariant = "elevated" | "outlined" | "inset";

export interface CardProps {
  variant?: CardVariant;
  padding?: "none" | "sm" | "md" | "lg";
  class?: string;
  children?: JSXChildren;
}

const variants: Record<CardVariant, string> = {
  elevated: "border border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-1)]",
  outlined: "border border-[var(--border-subtle)] bg-[var(--surface-1)]",
  inset: "border border-[var(--border-subtle)] bg-[var(--surface-inset)]",
};

// Cards are feature surfaces: give them the generous radius. Menus, dialogs
// and form chrome stay tight on --radius-md / --radius-sm.

const paddings: Record<NonNullable<CardProps["padding"]>, string> = {
  none: "",
  sm: "p-3",
  md: "p-4",
  lg: "p-5",
};

/** Surface container with three elevation levels. */
export const Card = component$<CardProps>((props) => (
  <div
      class={cx(
      "rounded-[var(--radius-2xl)]",
      variants[props.variant ?? "elevated"],
      paddings[props.padding ?? "md"],
      props.class,
    )}
  >
    <Slot />
  </div>
));

export interface CardHeaderProps {
  title: string;
  description?: string;
  /** Trailing slot, aligned to the title's first line (for example a Dropdown or Badge). */
  actions?: JSXChildren;
  class?: string;
}

/** Card title, optional supporting line and trailing actions. */
export const CardHeader = component$<CardHeaderProps>((props) => (
  <div class={cx("flex items-start justify-between gap-3", props.class)}>
    <div class="min-w-0">
      <h3 class="font-display text-[15px] leading-snug font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
        {props.title}
      </h3>
      {props.description ? (
        <p class="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          {props.description}
        </p>
      ) : null}
    </div>
    {props.actions ? <div class="flex shrink-0 items-center gap-1.5">{props.actions}</div> : null}
  </div>
));

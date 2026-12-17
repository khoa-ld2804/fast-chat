import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "./cx";

type IconName = Parameters<typeof Icon>[0]["name"];

export interface EmptyStateProps {
  icon?: IconName;
  title: string;
  description?: string;
  /** Action buttons or links. */
  action?: JSXChildren;
  size?: "sm" | "md";
  class?: string;
  children?: JSXChildren;
}

/** Empty placeholder with a clear next action. */
export const EmptyState = component$<EmptyStateProps>((props) => {
  const compact = props.size === "sm";
  return (
    <div
      class={cx(
        "flex flex-col items-center text-center",
        compact ? "px-4 py-7" : "px-6 py-12",
        props.class,
      )}
    >
      {props.icon ? (
        <span
          aria-hidden="true"
          class={cx(
            "grid place-items-center rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-tertiary)]",
            compact ? "h-9 w-9" : "h-11 w-11",
          )}
        >
          <Icon name={props.icon} size={compact ? 17 : 20} />
        </span>
      ) : null}
      <h3
        class={cx(
          "font-display font-semibold tracking-[-0.01em] text-[var(--text-primary)]",
          compact ? "text-[14px]" : "text-[15px]",
          props.icon && (compact ? "mt-3" : "mt-4"),
        )}
      >
        {props.title}
      </h3>
      {props.description ? (
        <p class="mt-1 max-w-[360px] text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {props.description}
        </p>
      ) : null}
      {props.action ? <div class="mt-4 flex flex-wrap items-center justify-center gap-2">{props.action}</div> : null}
      <Slot />
    </div>
  );
});

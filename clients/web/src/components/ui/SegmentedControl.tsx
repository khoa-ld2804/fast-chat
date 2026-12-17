import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { cx } from "./cx";

export interface SegmentedOption {
  value: string;
  label: string;
}

export interface SegmentedControlProps {
  options: SegmentedOption[];
  value?: string;
  defaultValue?: string;
  onChange$?: QRL<(value: string) => void>;
  size?: "sm" | "md";
  fullWidth?: boolean;
  class?: string;
  "aria-label"?: string;
}

const sizes: Record<"sm" | "md", string> = {
  sm: "h-7 px-3 text-[12.5px]",
  md: "h-8 px-3.5 text-[13px]",
};

/** Pill-style single-choice control on a recessed track. */
export const SegmentedControl = component$<SegmentedControlProps>((props) => {
  const state = useSignal(props.defaultValue ?? props.options[0]?.value ?? "");
  const active = props.value !== undefined ? props.value : state.value;
  const size = props.size ?? "md";
  return (
    <div
      role="group"
      aria-label={props["aria-label"]}
      class={cx(
        "inline-flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5",
        props.fullWidth ? "flex w-full" : "w-fit",
        props.class,
      )}
    >
      {props.options.map((option) => {
        const selected = option.value === active;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick$={() => {
              if (props.value === undefined) state.value = option.value;
              props.onChange$?.(option.value);
            }}
            class={cx(
              "inline-flex items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
              sizes[size],
              props.fullWidth && "flex-1",
              selected
                ? "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
});

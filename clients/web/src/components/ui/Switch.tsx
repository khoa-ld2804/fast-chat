import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { cx } from "./cx";

export interface SwitchProps {
  /** Controlled state. Leave undefined to use the built-in uncontrolled state. */
  checked?: boolean;
  defaultChecked?: boolean;
  onChange$?: QRL<(checked: boolean) => void>;
  label?: string;
  description?: string;
  disabled?: boolean;
  size?: "xs" | "sm" | "md";
  class?: string;
  "aria-label"?: string;
}

const trackSizes: Record<"xs" | "sm" | "md", string> = {
  xs: "h-[18px] w-8",
  sm: "h-5 w-9",
  md: "h-6 w-11",
};
const thumbSizes: Record<"xs" | "sm" | "md", string> = {
  xs: "size-3",
  sm: "size-4",
  md: "size-5",
};
const thumbOn: Record<"xs" | "sm" | "md", string> = {
  xs: "translate-x-4",
  sm: "translate-x-4",
  md: "translate-x-5",
};

/** Accessible on/off switch built on a button with `role="switch"`. */
export const Switch = component$<SwitchProps>((props) => {
  const state = useSignal(props.defaultChecked ?? false);
  const on = props.checked !== undefined ? props.checked : state.value;
  const size = props.size ?? "md";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={props.label ? undefined : props["aria-label"]}
      disabled={props.disabled}
      onClick$={() => {
        const next = !on;
        if (props.checked === undefined) state.value = next;
        props.onChange$?.(next);
      }}
      class={cx(
        "group inline-flex items-center gap-3 text-left disabled:cursor-not-allowed disabled:opacity-50",
        props.class,
      )}
    >
      <span
        aria-hidden="true"
        class={cx(
          "relative inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--focus-ring)]",
          trackSizes[size],
          on ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]",
        )}
      >
        <span
          class={cx(
            "inline-block rounded-full bg-[var(--text-on-accent)] shadow-[var(--shadow-1)] transition-transform duration-150",
            thumbSizes[size],
            on ? thumbOn[size] : "translate-x-0",
          )}
        />
      </span>
      {props.label || props.description ? (
        <span class="flex min-w-0 flex-col gap-0.5">
          {props.label ? (
            <span class="text-[13px] leading-tight font-medium text-[var(--text-primary)]">
              {props.label}
            </span>
          ) : null}
          {props.description ? (
            <span class="text-[12px] leading-snug text-[var(--text-tertiary)]">{props.description}</span>
          ) : null}
        </span>
      ) : null}
    </button>
  );
});

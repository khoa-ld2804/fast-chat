import { component$ } from "@qwik.dev/core";
import { cx } from "./cx";

export interface DividerProps {
  orientation?: "horizontal" | "vertical";
  /** Optional centered caption on a horizontal divider. */
  label?: string;
  class?: string;
}

/** Hairline rule. Horizontal by default; vertical fills the height of a flex row. */
export const Divider = component$<DividerProps>((props) => {
  if (props.orientation === "vertical") {
    return (
      <span
        role="separator"
        aria-orientation="vertical"
        class={cx("w-px shrink-0 self-stretch bg-[var(--border-subtle)]", props.class)}
      />
    );
  }
  if (!props.label) {
    return (
      <div
        role="separator"
        class={cx("h-px w-full bg-[var(--border-subtle)]", props.class)}
      />
    );
  }
  return (
    <div role="separator" class={cx("flex w-full items-center gap-3", props.class)}>
      <span class="h-px flex-1 bg-[var(--border-subtle)]" />
      <span class="font-mono text-[11px] tracking-[0.02em] text-[var(--text-tertiary)]">{props.label}</span>
      <span class="h-px flex-1 bg-[var(--border-subtle)]" />
    </div>
  );
});

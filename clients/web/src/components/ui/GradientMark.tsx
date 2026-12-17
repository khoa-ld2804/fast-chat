import { component$ } from "@qwik.dev/core";
import { cx } from "./cx";

export interface GradientMarkProps {
  /** Optional 20px hairline rule beside the pixel. */
  rule?: boolean;
  class?: string;
}

/**
 * Signature purple→cyan pixel mark. Sits in normal flow beside a title or brand
 * moment, never as a full-width strip or edge bar. Use at most once per surface.
 */
export const GradientMark = component$<GradientMarkProps>((props) => (
  <span aria-hidden="true" class={cx("inline-flex shrink-0 items-center gap-1.5", props.class)}>
    <span class="block size-2.5 rounded-[var(--radius-sm)] bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]" />
    {props.rule ? <span class="block h-px w-5 bg-[var(--border-strong)]" /> : null}
  </span>
));

import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { cx } from "./cx";

export type TooltipSide = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  content: string;
  side?: TooltipSide;
  class?: string;
  children?: JSXChildren;
}

const sides: Record<TooltipSide, string> = {
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  bottom: "top-full left-1/2 mt-2 -translate-x-1/2",
  left: "right-full top-1/2 mr-2 -translate-y-1/2",
  right: "left-full top-1/2 ml-2 -translate-y-1/2",
};

/** CSS-only tooltip that appears on hover or keyboard focus of its child. */
export const Tooltip = component$<TooltipProps>((props) => (
  <span class={cx("group relative inline-flex", props.class)}>
    <Slot />
    <span
      role="tooltip"
      class={cx(
        "pointer-events-none invisible absolute z-50 rounded-[var(--radius-sm)] bg-[var(--text-primary)] px-2 py-1 text-[11.5px] leading-none font-medium whitespace-nowrap text-[var(--surface-0)] opacity-0 shadow-[var(--shadow-2)] transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100",
        sides[props.side ?? "top"],
      )}
    >
      {props.content}
    </span>
  </span>
));

import { component$, type QRL } from "@qwik.dev/core";
import { cx, focusRing } from "~/components/ui/cx";
import { BUBBLE_STYLE_OPTIONS, type BubbleStyleId } from "~/lib/design";
import { SwitchPill, sectionLabel, switchRow } from "./shared";

export interface BubbleSectionProps {
  bubbleStyle: BubbleStyleId;
  bubbleMine: boolean;
  onChangeStyle$: QRL<(style: BubbleStyleId) => void>;
  onToggleMine$: QRL<() => void>;
}

/** Bubble style picker + "bubble my messages" switch (only meaningful in bubbles layout). */
export const BubbleSection = component$<BubbleSectionProps>((props) => {
  const noBubbles = props.bubbleStyle === "none";
  return (
    <div>
      <h4 class={sectionLabel}>Bubble style</h4>
      <div role="group" aria-label="Bubble style" class="mt-2 grid grid-cols-2 gap-1">
        {BUBBLE_STYLE_OPTIONS.map((option) => {
          const active = props.bubbleStyle === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              title={option.blurb}
              onClick$={() => props.onChangeStyle$(option.id)}
              class={cx(
                "inline-flex h-7 w-full items-center justify-center rounded-[var(--radius-md)] border px-2 text-[11px] font-semibold transition-colors duration-150",
                focusRing,
                active
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={props.bubbleMine}
        disabled={noBubbles}
        onClick$={() => props.onToggleMine$()}
        class={cx(
          "mt-1.5",
          switchRow,
          noBubbles ? "cursor-not-allowed opacity-55" : "hover:border-[var(--border-strong)]",
        )}
      >
        <span class="min-w-0">
          <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
            Bubble my messages
          </span>
          <span class="mt-0.5 block text-[9.5px] leading-snug text-[var(--text-tertiary)]">
            {noBubbles
              ? "Unavailable while bubble style is No bubbles."
              : "Show your own messages as bubbles. Others keep the style above."}
          </span>
        </span>
        <SwitchPill on={props.bubbleMine} />
      </button>
    </div>
  );
});

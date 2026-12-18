import { component$, type QRL } from "@qwik.dev/core";
import { cx, focusRing } from "~/components/ui/cx";
import {
  BUBBLE_STYLE_OPTIONS,
  BUBBLE_TARGET_OPTIONS,
  type BubbleStyleId,
  type BubbleTargetId,
} from "~/core/appearance/design";
import { sectionLabel } from "./shared";

export interface BubbleSectionProps {
  bubbleStyleMine: BubbleStyleId;
  bubbleStyleOther: BubbleStyleId;
  onChangeMine$: QRL<(style: BubbleStyleId) => void>;
  onChangeOther$: QRL<(style: BubbleStyleId) => void>;
}

const TARGETS: readonly {
  id: BubbleTargetId;
  label: string;
  blurb: string;
}[] = [
  {
    id: "mine",
    label: "Your bubble",
    blurb: BUBBLE_TARGET_OPTIONS.find((option) => option.id === "mine")?.blurb ?? "",
  },
  {
    id: "other",
    label: "Others' bubble",
    blurb: BUBBLE_TARGET_OPTIONS.find((option) => option.id === "other")?.blurb ?? "",
  },
];

function bubblePreviewClass(style: BubbleStyleId, target: BubbleTargetId): string {
  if (style === "none") {
    return "border-transparent bg-transparent text-[var(--text-tertiary)]";
  }
  if (target === "mine") {
    if (style === "solid") {
      return "border-[var(--accent-border)] bg-[var(--accent)] text-[var(--text-on-accent)]";
    }
    if (style === "outline") {
      return "border-[var(--accent-border)] bg-transparent text-[var(--accent-text)]";
    }
    return "border-[var(--border-subtle)] bg-[var(--accent-soft)] text-[var(--accent-text)]";
  }
  if (style === "solid") {
    return "border-[var(--border-subtle)] bg-[var(--bubble-other-bg)] text-[var(--bubble-other-fg)]";
  }
  if (style === "outline") {
    return "border-[var(--border-strong)] bg-transparent text-[var(--text-secondary)]";
  }
  return "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)]";
}

/** Independent bubble style pickers for your messages and everyone else's. */
export const BubbleSection = component$<BubbleSectionProps>((props) => {
  return (
    <div>
      <h4 class={sectionLabel}>Bubble style</h4>
      <div class="mt-2 flex flex-col gap-2.5">
        {TARGETS.map((target) => {
          const selected =
            target.id === "mine" ? props.bubbleStyleMine : props.bubbleStyleOther;
          const onChange$ = target.id === "mine" ? props.onChangeMine$ : props.onChangeOther$;
          return (
            <div key={target.id} data-bubble-target={target.id}>
              <div class="flex items-center justify-between gap-2">
                <h5
                  class="m-0 text-[11px] font-semibold leading-tight text-[var(--text-primary)]"
                  title={target.blurb}
                >
                  {target.label}
                </h5>
                <span
                  aria-hidden="true"
                  class={cx(
                    "inline-block max-w-[150px] truncate border px-2 py-0.5 text-[9.5px] font-medium leading-tight",
                    bubblePreviewClass(selected, target.id),
                  )}
                  style={{ borderRadius: "var(--radius-md)" }}
                >
                  Sample message
                </span>
              </div>
              <div
                role="group"
                aria-label={target.label}
                class="mt-1.5 grid grid-cols-2 gap-1"
              >
                {BUBBLE_STYLE_OPTIONS.map((option) => {
                  const active = selected === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      title={option.blurb}
                      onClick$={() => onChange$(option.id)}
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
            </div>
          );
        })}
      </div>
    </div>
  );
});

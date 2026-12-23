/** Forum vote control: outlined arrows with locally tracked score. */

import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "../cx";
import type { Vote } from "./forumTypes";

/** Reddit/YouTube-style outlined vote control: up arrow, score, down arrow. */
export const VoteControl = component$<{
  score: number;
  label: string;
  onVote$?: QRL<(score: number) => void>;
}>((props) => {
  const vote = useSignal<Vote>(0);
  const shown = props.score + vote.value;

  const toggle = $((direction: Exclude<Vote, 0>) => {
    vote.value = vote.value === direction ? 0 : direction;
    props.onVote$?.(props.score + vote.value);
  });

  return (
    <span
      role="group"
      aria-label={`Vote on ${props.label}`}
      class="inline-flex shrink-0 items-center gap-0.5"
    >
      <button
        type="button"
        aria-label={`Upvote ${props.label}`}
        aria-pressed={vote.value === 1}
        onClick$={() => toggle(1)}
        class={cx(
          "grid size-6 place-items-center rounded-full transition-colors duration-150",
          focusRing,
          vote.value === 1
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)]",
        )}
      >
        <Icon name="arrow-up" size={14} strokeWidth={2.25} />
      </button>
      <span
        class="min-w-4 text-center font-mono text-[10.5px] leading-none font-semibold tabular-nums text-[var(--text-secondary)]"
        aria-live="polite"
      >
        {shown}
      </span>
      <button
        type="button"
        aria-label={`Downvote ${props.label}`}
        aria-pressed={vote.value === -1}
        onClick$={() => toggle(-1)}
        class={cx(
          "grid size-6 place-items-center rounded-full transition-colors duration-150",
          focusRing,
          vote.value === -1
            ? "bg-[var(--danger-soft)] text-[var(--danger)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--danger)]",
        )}
      >
        <Icon name="arrow-down" size={14} strokeWidth={2.25} />
      </button>
    </span>
  );
});

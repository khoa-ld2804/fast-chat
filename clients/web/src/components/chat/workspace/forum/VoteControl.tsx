/* Reddit/YouTube-style outlined vote control: up arrow, score, down arrow. */

import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import type { ForumVoteValue } from "~/core/forum";

export interface VoteControlProps {
  score: number;
  vote: ForumVoteValue;
  label: string;
  onVote$: QRL<(value: ForumVoteValue) => void>;
}

export const VoteControl = component$<VoteControlProps>((props) => {
  const { onVote$ } = props;
  const vote = props.vote;

  return (
    <span
      role="group"
      aria-label={`Vote on ${props.label}`}
      class="inline-flex shrink-0 items-center gap-0.5"
    >
      <button
        type="button"
        aria-label={`Upvote ${props.label}`}
        aria-pressed={vote === "up"}
        title="Upvote"
        onClick$={() => onVote$(vote === "up" ? "none" : "up")}
        class={cx(
          "grid size-8 place-items-center rounded-full transition-colors duration-150 sm:size-6",
          focusRing,
          vote === "up"
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)]",
        )}
      >
        <Icon name="arrow-up" size={14} strokeWidth={2.25} />
      </button>
      <span
        class={cx(
          "min-w-5 text-center font-mono text-[11px] leading-none font-semibold tabular-nums sm:text-[10.5px]",
          vote === "up"
            ? "text-[var(--accent-text)]"
            : vote === "down"
              ? "text-[var(--danger)]"
              : "text-[var(--text-secondary)]",
        )}
        aria-live="polite"
      >
        {props.score}
      </span>
      <button
        type="button"
        aria-label={`Downvote ${props.label}`}
        aria-pressed={vote === "down"}
        title="Downvote"
        onClick$={() => onVote$(vote === "down" ? "none" : "down")}
        class={cx(
          "grid size-8 place-items-center rounded-full transition-colors duration-150 sm:size-6",
          focusRing,
          vote === "down"
            ? "bg-[var(--danger-soft)] text-[var(--danger)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--danger)]",
        )}
      >
        <Icon name="arrow-down" size={14} strokeWidth={2.25} />
      </button>
    </span>
  );
});

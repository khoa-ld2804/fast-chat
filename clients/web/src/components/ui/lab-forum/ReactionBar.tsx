/** Forum reaction bar: toggleable emoji chips and a small add-reaction picker. */

import {
  $,
  component$,
  useOnDocument,
  useSignal,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "../cx";
import { REACTION_CHOICES } from "./forumData";
import type { ForumReaction } from "./forumTypes";

/** Slack-style emoji reactions: active chips toggle, plus opens a small picker. */
export const ReactionBar = component$<{
  initial: ForumReaction[];
  label: string;
  onReact$?: QRL<(emoji: string, active: boolean) => void>;
}>((props) => {
  const reactions = useSignal<ForumReaction[]>(
    props.initial.map((reaction) => ({ ...reaction })),
  );
  const pickerOpen = useSignal(false);

  useOnDocument(
    "keydown",
    $((event) => {
      if (pickerOpen.value && (event as KeyboardEvent).key === "Escape") {
        pickerOpen.value = false;
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      if (!pickerOpen.value) return;
      const target = event.target as Element | null;
      if (!target?.closest("[data-forum-reaction-picker],[data-forum-reaction-toggle]")) {
        pickerOpen.value = false;
      }
    }),
  );

  const toggle = $((emoji: string) => {
    const existing = reactions.value.find((reaction) => reaction.emoji === emoji);
    if (existing) {
      const active = !existing.mine;
      const nextCount = Math.max(0, existing.count + (active ? 1 : -1));
      reactions.value = reactions.value
        .map((reaction) =>
          reaction.emoji === emoji
            ? { ...reaction, mine: nextCount > 0 && active, count: nextCount }
            : reaction,
        )
        .filter((reaction) => reaction.count > 0);
      props.onReact$?.(emoji, active);
      return;
    }
    reactions.value = [...reactions.value, { emoji, count: 1, mine: true }];
    pickerOpen.value = false;
    props.onReact$?.(emoji, true);
  });

  return (
    <span
      role="group"
      aria-label={`Reactions on ${props.label}`}
      class="inline-flex min-w-0 flex-wrap items-center gap-1"
    >
      {reactions.value.map((reaction) => (
        <button
          key={reaction.emoji}
          type="button"
          aria-pressed={reaction.mine}
          aria-label={`${reaction.emoji} ${reaction.count} ${reaction.count === 1 ? "reaction" : "reactions"}, ${reaction.mine ? "including yours" : "click to add yours"}`}
          onClick$={() => toggle(reaction.emoji)}
          class={cx(
            "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] leading-none transition-colors duration-150",
            focusRing,
            reaction.mine
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
          )}
        >
          <span aria-hidden="true" class="text-[12px] leading-none">{reaction.emoji}</span>
          <span class="font-mono text-[10.5px] font-medium tabular-nums">{reaction.count}</span>
        </button>
      ))}
      <span class="relative inline-flex">
        <button
          type="button"
          aria-label={`Add reaction to ${props.label}`}
          aria-expanded={pickerOpen.value}
          title="Add reaction"
          data-forum-reaction-toggle
          onClick$={() => {
            pickerOpen.value = !pickerOpen.value;
          }}
          class={cx(
            "grid size-6 place-items-center rounded-full border border-dashed border-[var(--border-strong)] text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
            focusRing,
          )}
        >
          <Icon name="smile" size={13} />
        </button>
        {pickerOpen.value ? (
          <span
            role="group"
            aria-label="Pick a reaction"
            data-forum-reaction-picker
            class="ui-pop-in absolute right-0 bottom-[calc(100%+6px)] z-30 flex w-max flex-nowrap items-center gap-0.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-2)]"
          >
            {REACTION_CHOICES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`Add ${emoji} reaction`}
                onClick$={() => toggle(emoji)}
                class={cx(
                  "grid size-7 place-items-center rounded-full text-[14px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)]",
                  focusRing,
                )}
              >
                <span aria-hidden="true">{emoji}</span>
              </button>
            ))}
          </span>
        ) : null}
      </span>
    </span>
  );
});

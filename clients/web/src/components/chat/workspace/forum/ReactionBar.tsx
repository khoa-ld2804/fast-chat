/* Inline Slack-style reaction chips + shared emoji picker (no award concept). */

import { $, component$, useOnDocument, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import { FORUM_REACTION_CHOICES, type ForumReaction } from "~/core/forum";

export interface ReactionBarProps {
  reactions: readonly ForumReaction[];
  label: string;
  onToggle$: QRL<(emoji: string) => void>;
}

const ReactionChip = component$<{
  reaction: ForumReaction;
  label: string;
  onToggle$: QRL<(emoji: string) => void>;
}>((props) => {
  const { onToggle$ } = props;
  const emoji = props.reaction.emoji;
  const mine = props.reaction.mine === true;
  return (
    <button
      type="button"
      aria-label={`${mine ? "Remove" : "Add"} ${emoji} reaction to ${props.label}`}
      aria-pressed={mine}
      title={`${mine ? "Remove" : "Add"} ${emoji} reaction`}
      onClick$={() => onToggle$(emoji)}
      class={cx(
        "inline-flex h-8 items-center gap-1 rounded-full border px-2 text-[11px] leading-none transition-colors duration-150 sm:h-6",
        focusRing,
        mine
          ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
          : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
      )}
    >
      <span aria-hidden="true" class="text-[12px] leading-none">
        {emoji}
      </span>
      <span class="font-mono text-[10.5px] font-medium tabular-nums">
        {props.reaction.count}
      </span>
    </button>
  );
});

const ReactionOption = component$<{
  emoji: string;
  onPick$: QRL<(emoji: string) => void>;
  onClose$: QRL<() => void>;
}>((props) => {
  const { onPick$, onClose$ } = props;
  const emoji = props.emoji;
  return (
    <button
      type="button"
      role="menuitem"
      aria-label={`React with ${emoji}`}
      onClick$={() => {
        onClose$();
        onPick$(emoji);
      }}
      class={cx(
        "grid size-9 place-items-center rounded-full text-[15px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)] sm:size-7 sm:text-[14px]",
        focusRing,
      )}
    >
      <span aria-hidden="true">{emoji}</span>
    </button>
  );
});

export const ReactionBar = component$<ReactionBarProps>((props) => {
  const { onToggle$ } = props;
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
      if (
        !target?.closest(
          "[data-forum-reaction-picker],[data-forum-reaction-toggle]",
        )
      ) {
        pickerOpen.value = false;
      }
    }),
  );

  return (
    <span class="inline-flex min-w-0 flex-wrap items-center gap-1">
      {props.reactions.map((reaction) => (
        <ReactionChip
          key={reaction.emoji}
          reaction={reaction}
          label={props.label}
          onToggle$={onToggle$}
        />
      ))}
      <span class="relative inline-flex">
        <button
          type="button"
          aria-label={`Add reaction to ${props.label}`}
          aria-expanded={pickerOpen.value}
          aria-haspopup="menu"
          title="Add reaction"
          data-forum-reaction-toggle="true"
          onClick$={() => {
            pickerOpen.value = !pickerOpen.value;
          }}
          class={cx(
            "grid size-8 place-items-center rounded-full border border-dashed border-[var(--border-strong)] text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] sm:size-6",
            focusRing,
          )}
        >
          <Icon name="smile" size={13} />
        </button>
        {pickerOpen.value ? (
          <span
            role="menu"
            aria-label={`React to ${props.label}`}
            data-forum-reaction-picker="true"
            class="ui-pop-in absolute bottom-full left-0 z-40 mb-1.5 flex max-w-[min(18rem,calc(100vw-2rem))] flex-wrap gap-0.5 rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1.5 shadow-[var(--shadow-2)]"
          >
            {FORUM_REACTION_CHOICES.map((emoji) => (
              <ReactionOption
                key={emoji}
                emoji={emoji}
                onPick$={onToggle$}
                onClose$={() => {
                  pickerOpen.value = false;
                }}
              />
            ))}
          </span>
        ) : null}
      </span>
    </span>
  );
});

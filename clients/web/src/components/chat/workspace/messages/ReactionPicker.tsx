import { component$, type QRL } from "@qwik.dev/core";
import { EMOJI, cx } from "../../primitives";

export interface ReactionPickerProps {
  messageId: string;
  top: number;
  left: number;
  mineEmojis: string[];
  onReact$: QRL<(messageId: string, emoji: string) => void>;
}

const ReactionPicker = component$<ReactionPickerProps>((props) => {
  return (
    <div
      data-reaction-picker
      role="dialog"
      aria-label="Add a reaction"
      class="fixed z-[70] w-[228px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--shadow-2)]"
      style={{
        top: `${props.top}px`,
        left: `${props.left}px`,
      }}
    >
      <div class="px-1 pb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
        Pick reactions
      </div>
      <div class="grid grid-cols-6 gap-0.5">
        {EMOJI.map((emoji) => {
          const mine = props.mineEmojis.includes(emoji);
          return (
            <button
              key={emoji}
              type="button"
              aria-label={`React with ${emoji}`}
              aria-pressed={mine}
              title={mine ? `Remove ${emoji}` : `React with ${emoji}`}
              onClick$={() => props.onReact$(props.messageId, emoji)}
              class={cx(
                "inline-flex size-8 items-center justify-center rounded-full text-[16px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
                mine &&
                  "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]",
              )}
            >
              {emoji}
            </button>
          );
        })}
      </div>
    </div>
  );
});

export { ReactionPicker };

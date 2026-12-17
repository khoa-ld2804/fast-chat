import { component$, type QRL } from "@qwik.dev/core";
import { EMOJI } from "../../primitives";

export interface EmojiPickerProps {
  onPick$: QRL<(emoji: string) => void>;
}

/** Frequently used emoji panel; clicking inserts and keeps the popover open. */
export const EmojiPicker = component$<EmojiPickerProps>((props) => {
  return (
    <div
      role="dialog"
      aria-label="Insert emoji"
      class="ui-pop-in absolute bottom-[calc(100%+8px)] left-0 z-40 w-[272px] max-w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--shadow-2)]"
    >
      <div class="flex items-center justify-between gap-2 px-1.5 pb-1.5">
        <span class="font-mono text-[9px] uppercase tracking-[0.16em] text-[var(--text-tertiary)]">
          Frequently used
        </span>
        <span class="font-mono text-[9px] text-[var(--text-tertiary)]">click multiple</span>
      </div>
      <div class="grid grid-cols-8 gap-1">
        {EMOJI.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={`Insert ${emoji}`}
            onClick$={() => props.onPick$(emoji)}
            class="inline-flex size-7 items-center justify-center rounded-[var(--radius-sm)] text-[15px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
});

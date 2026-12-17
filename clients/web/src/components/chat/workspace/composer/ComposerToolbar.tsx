import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "../../primitives";

export interface ComposerToolbarProps {
  compact?: boolean;
  emojiOpen: boolean;
  hint: string;
  nearLimit: boolean;
  count: number;
  maxLength: number;
  canSend: boolean;
  onAttach$: QRL<() => void>;
  onToggleEmoji$: QRL<() => void>;
  onSubmit$: QRL<() => void>;
}

/** Composer footer row: attach, emoji toggle, send-key hint, length warning and send button. */
export const ComposerToolbar = component$<ComposerToolbarProps>((props) => {
  const { onAttach$, onToggleEmoji$, onSubmit$ } = props;

  return (
    <div class="flex items-center gap-0.5 px-2 pb-1.5 pt-0">
      <button
        type="button"
        title="Attach a file"
        aria-label="Attach a file"
        onClick$={() => onAttach$()}
        class="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-7"
      >
        <Icon name="paperclip" size={15} />
      </button>
      <button
        type="button"
        title="Add emoji"
        aria-label="Add emoji"
        aria-expanded={props.emojiOpen}
        onClick$={() => onToggleEmoji$()}
        class={cx(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-7",
          props.emojiOpen
            ? "bg-[var(--surface-2)] text-[var(--accent-text)]"
            : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        )}
      >
        <Icon name="smile" size={15} />
      </button>
      {!props.compact && (
        <span class="ml-2 hidden font-mono text-[9.5px] uppercase tracking-[0.1em] text-[var(--text-tertiary)] md:block">
          {props.hint}
        </span>
      )}

      <span class="flex-1" />

      {props.nearLimit && (
        <span
          class={cx(
            "mr-1.5 font-mono text-[10px] tabular-nums",
            props.count > props.maxLength - 100 ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]",
          )}
        >
          {props.count}/{props.maxLength}
        </span>
      )}

      <button
        type="button"
        title="Send message"
        aria-label="Send message"
        disabled={!props.canSend}
        onClick$={() => onSubmit$()}
        class={cx(
          "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:h-7 sm:rounded-[8px] sm:px-2.5 sm:text-[11.5px]",
          props.canSend
            ? "bg-[var(--accent)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]"
            : "cursor-not-allowed bg-[var(--surface-2)] text-[var(--text-tertiary)]",
        )}
      >
        <span>Send</span>
        <Icon name="send" size={12} />
      </button>
    </div>
  );
});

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
  /** True while an attachment is still uploading (send waits for it). */
  uploading?: boolean;
  submitLabel?: string;
  onAttach$: QRL<() => void>;
  onToggleEmoji$: QRL<() => void>;
  onSubmit$: QRL<() => void>;
}

/** Composer footer row: attach, emoji toggle, send-key hint, length warning and send button. */
export const ComposerToolbar = component$<ComposerToolbarProps>((props) => {
  const { onAttach$, onToggleEmoji$, onSubmit$ } = props;
  const label = props.submitLabel ?? "Send";

  return (
    <div class="flex items-center gap-0.5 px-2 pb-1.5 pt-0">
      <button
        type="button"
        title="Attach a file (up to 25 MB)"
        aria-label="Attach a file"
        onClick$={() => onAttach$()}
        class="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-7"
      >
        <Icon name="paperclip" size={15} />
      </button>
      <button
        type="button"
        data-emoji-toggle
        title={props.emojiOpen ? "Close emoji picker" : "Insert emoji or sticker"}
        aria-label={props.emojiOpen ? "Close emoji picker" : "Insert emoji or sticker"}
        aria-expanded={props.emojiOpen}
        aria-pressed={props.emojiOpen}
        onClick$={() => onToggleEmoji$()}
        class={cx(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-7",
          props.emojiOpen
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        )}
      >
        <Icon name="smile" size={15} />
      </button>

      <span class="ml-1 hidden min-w-0 flex-1 items-center gap-1.5 truncate text-[10.5px] text-[var(--text-tertiary)] sm:flex">
        {props.uploading ? "Uploading attachment…" : props.hint}
      </span>
      <span class="ml-auto flex items-center gap-1.5 sm:ml-1">
        {(props.nearLimit || props.count > props.maxLength * 0.8) && (
          <span
            class={cx(
              "font-mono text-[10px] tabular-nums",
              props.nearLimit ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]",
            )}
          >
            {props.count}/{props.maxLength}
          </span>
        )}
        <button
          type="button"
          data-composer-submit
          disabled={!props.canSend}
          aria-label={label}
          title={props.canSend ? `${label} (Enter)` : "Write a message to send"}
          onClick$={() => onSubmit$()}
          class={cx(
            "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:h-7 sm:rounded-[8px] sm:px-2.5 sm:text-[11.5px]",
            props.canSend
              ? "bg-[var(--accent)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]"
              : "cursor-not-allowed bg-[var(--surface-2)] text-[var(--text-tertiary)]",
          )}
        >
          <span>{label}</span>
          <Icon name="send" size={12} />
        </button>
      </span>
    </div>
  );
});

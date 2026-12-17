import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { ChatAttachment, ChatReplyRef } from "../../primitives";

export interface ComposerReplyContextProps {
  replyTo: ChatReplyRef;
  onCancelReply$?: QRL<() => void>;
}

/** Reply preview bar shown above the composer input. */
export const ComposerReplyContext = component$<ComposerReplyContextProps>((props) => {
  return (
    <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 text-[11.5px] text-[var(--text-tertiary)] sm:px-4 sm:py-2">
      <Icon name="reply" size={12} class="shrink-0" />
      <span class="shrink-0">
        Replying to <span class="font-medium text-[var(--text-secondary)]">{props.replyTo.author}</span>
      </span>
      <span class="min-w-0 flex-1 truncate">{props.replyTo.text}</span>
      <button
        type="button"
        title="Cancel reply"
        aria-label="Cancel reply"
        onClick$={() => props.onCancelReply$?.()}
        class="inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-5 sm:rounded-[4px]"
      >
        <Icon name="x" size={12} />
      </button>
    </div>
  );
});

export interface ComposerAttachmentChipProps {
  attachment: ChatAttachment;
  onRemove$: QRL<() => void>;
}

/** Pending attachment preview above the composer input. */
export const ComposerAttachmentChip = component$<ComposerAttachmentChipProps>((props) => {
  const attached = props.attachment;
  return (
    <div class="flex items-center gap-2 px-3 pt-2 sm:px-4 sm:pt-2.5">
      <span class="inline-flex h-9 max-w-full items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] pl-2 pr-0.5 text-[11.5px] text-[var(--text-secondary)] sm:h-7 sm:max-w-[300px] sm:pr-1">
        <Icon
          name={attached.kind === "image" ? "image" : "file-text"}
          size={13}
          class="shrink-0 text-[var(--text-tertiary)]"
        />
        <span class="truncate font-medium text-[var(--text-primary)]">{attached.name}</span>
        <span class="hidden shrink-0 font-mono text-[10px] text-[var(--text-tertiary)] sm:inline">
          {attached.meta}
        </span>
        <button
          type="button"
          title="Remove attachment"
          aria-label="Remove attachment"
          onClick$={() => props.onRemove$()}
          class="inline-flex size-8 shrink-0 items-center justify-center rounded-[4px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-5"
        >
          <Icon name="x" size={11} />
        </button>
      </span>
    </div>
  );
});

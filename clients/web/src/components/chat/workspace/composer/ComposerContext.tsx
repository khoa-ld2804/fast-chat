import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, type ChatAttachment, type ChatReplyRef } from "../../primitives";

export interface ComposerReplyContextProps {
  replyTo: ChatReplyRef;
  onCancelReply$?: QRL<() => void>;
}

/** Reply preview bar shown above the composer input. */
export const ComposerReplyContext = component$<ComposerReplyContextProps>((props) => {
  const preview = props.replyTo.quote ? `“${props.replyTo.quote}”` : props.replyTo.text;
  return (
    <div
      class="flex min-w-0 items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 text-[11.5px] text-[var(--text-tertiary)] sm:px-4 sm:py-1.5"
      data-composer-reply
      data-reply-quote={props.replyTo.quote ? "true" : undefined}
    >
      <Icon name="reply" size={12} class="shrink-0" />
      <span class="min-w-0 max-w-[48%] shrink-0 truncate">
        Replying to <span class="font-medium text-[var(--text-secondary)]">{props.replyTo.author}</span>
      </span>
      <span
        class={cx(
          "min-w-0 flex-1 truncate",
          props.replyTo.quote && "text-[var(--text-secondary)]",
        )}
        title={preview}
      >
        {preview}
      </span>
      <button
        type="button"
        title="Cancel reply"
        aria-label="Cancel reply"
        onClick$={() => props.onCancelReply$?.()}
        class="inline-flex size-8 shrink-0 items-center justify-center rounded-[4px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-5"
      >
        <Icon name="x" size={11} />
      </button>
    </div>
  );
});

export interface ComposerEditContextProps {
  original: string;
  onCancelEdit$?: QRL<() => void>;
}

/** Inline edit banner shown above the composer input. */
export const ComposerEditContext = component$<ComposerEditContextProps>((props) => {
  return (
    <div
      data-edit-context
      class="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 text-[11.5px] text-[var(--text-tertiary)] sm:px-4 sm:py-1.5"
    >
      <Icon name="edit" size={12} class="shrink-0 text-[var(--accent-text)]" />
      <span class="shrink-0 font-medium text-[var(--text-secondary)]">Editing message</span>
      <span class="min-w-0 flex-1 truncate">{props.original}</span>
      <button
        type="button"
        title="Cancel edit"
        aria-label="Cancel edit"
        onClick$={() => props.onCancelEdit$?.()}
        class="inline-flex size-8 shrink-0 items-center justify-center rounded-[4px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-5"
      >
        <Icon name="x" size={11} />
      </button>
    </div>
  );
});

export interface ComposerAttachmentChipProps {
  attached: ChatAttachment;
  progress?: number;
  uploading?: boolean;
  failed?: boolean;
  error?: string;
  onRemove$: QRL<() => void>;
  onRetry$?: QRL<() => void>;
}

const kindIcon = (kind: ChatAttachment["kind"]) =>
  kind === "image" ? "image" : kind === "voice" ? "mic" : "file-text";

/** Attachment chip with upload progress, failure and retry states. */
export const ComposerAttachmentChip = component$<ComposerAttachmentChipProps>((props) => {
  const attached = props.attached;
  const pct = Math.max(0, Math.min(100, Math.round(props.progress ?? attached.progress ?? 0)));
  const failed = props.failed || attached.status === "failed";
  const uploading = props.uploading ?? attached.status === "pending";

  return (
    <div class="px-2.5 pt-2 sm:px-3">
      <div
        data-attachment-chip
        role="group"
        aria-label={`Attachment ${attached.name}`}
        class="relative overflow-hidden rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2 py-1.5"
      >
        <div class="flex items-center gap-2">
          <span class="inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--surface-1)] text-[var(--text-secondary)]">
            <Icon name={kindIcon(attached.kind)} size={14} />
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-1.5">
              <span class="truncate text-[11.5px] font-medium text-[var(--text-primary)]">{attached.name}</span>
              {failed ? (
                <span class="shrink-0 font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[var(--danger)]">
                  Failed
                </span>
              ) : uploading ? (
                <span class="shrink-0 font-mono text-[9.5px] tabular-nums text-[var(--text-secondary)]">
                  {pct}%
                </span>
              ) : (
                <span class="shrink-0 font-mono text-[9.5px] uppercase tracking-[0.06em] text-[var(--success)]">
                  Ready
                </span>
              )}
            </span>
            <span class="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
              <span class="truncate">{props.error ?? attached.meta ?? (uploading ? "Uploading…" : "Attached")}</span>
            </span>
          </span>
          {failed && props.onRetry$ && (
            <button
              type="button"
              title="Retry upload"
              aria-label="Retry upload"
              onClick$={() => props.onRetry$?.()}
              class="inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="arrow-up" size={11} />
              Retry
            </button>
          )}
          <button
            type="button"
            title="Remove attachment"
            aria-label="Remove attachment"
            onClick$={() => props.onRemove$()}
            class="inline-flex size-8 shrink-0 items-center justify-center rounded-[4px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-5"
          >
            <Icon name="x" size={11} />
          </button>
        </div>
        {uploading && !failed && (
          <div
            class="absolute inset-x-0 bottom-0 h-[3px] bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]"
            role="progressbar"
            aria-label={`Uploading ${attached.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <div
              class="h-full bg-[var(--accent)] transition-[width] duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
});

/* Task detail attachments section: attach-file action and bound attachment rows with unbind. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { TaskAttachment } from "~/core/projects/types.ts";
import { formatBytes } from "../ui";

export interface TaskAttachmentsSectionProps {
  taskId: string;
  attachments: TaskAttachment[];
  readOnly: boolean;
  onUploadAttachment$?: QRL<(taskId: string) => void>;
  onUnbindAttachment$: QRL<(taskId: string, attachmentId: string) => void>;
}

export const TaskAttachmentsSection = component$<TaskAttachmentsSectionProps>(
  (props) => {
    return (
      <>
        {/* Attachments */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
              Attachments
            </h3>
            {!props.readOnly && props.onUploadAttachment$ ? (
              <button
                type="button"
                onClick$={() => props.onUploadAttachment$?.(props.taskId)}
                class="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="paperclip" size={12} />
                Attach file
              </button>
            ) : null}
          </div>
          {props.attachments.length === 0 ? (
            <p class="mt-1.5 text-[12px] text-[var(--text-tertiary)]">
              No attachments.
            </p>
          ) : (
            <ul class="mt-1.5 flex flex-col gap-1">
              {props.attachments.map((attachment) => (
                <li
                  key={attachment.id}
                  class="group flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5"
                >
                  <Icon
                    name="paperclip"
                    size={13}
                    class="shrink-0 text-[var(--text-tertiary)]"
                  />
                  <span class="min-w-0 flex-1 truncate text-[12.5px] text-[var(--text-primary)]">
                    {attachment.filename}
                  </span>
                  <span class="shrink-0 font-mono text-[10.5px] text-[var(--text-tertiary)]">
                    {formatBytes(attachment.sizeBytes)}
                  </span>
                  {!props.readOnly ? (
                    <button
                      type="button"
                      aria-label={`Remove attachment ${attachment.filename}`}
                      onClick$={() =>
                        props.onUnbindAttachment$(
                          props.taskId,
                          attachment.attachmentId,
                        )
                      }
                      class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-3)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                    >
                      <Icon name="x" size={12} />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </>
    );
  },
);

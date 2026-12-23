/* Task detail comment composer: draft textarea, byte-limit error, and submit button / read-only notice. */
import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { utf8Bytes } from "../ui";

export interface TaskCommentComposerProps {
  taskId: string;
  canComment: boolean;
  archived?: boolean;
  onCreateComment$: QRL<(taskId: string, bodyMarkdown: string) => void>;
}

export const TaskCommentComposer = component$<TaskCommentComposerProps>(
  (props) => {
    const commentDraft = useSignal("");
    const commentError = useSignal("");
    const commentBytes = utf8Bytes(commentDraft.value);

    const submitComment = $(() => {
      const body = commentDraft.value.trim();
      if (!body) return;
      if (utf8Bytes(body) > 4000) {
        commentError.value = "Comment is over 4,000 bytes";
        return;
      }
      commentError.value = "";
      props.onCreateComment$(props.taskId, commentDraft.value);
      commentDraft.value = "";
    });

    return (
      <>
        {/* Composer */}
        {props.canComment && !props.archived ? (
          <div class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <label for={`pm-comment-${props.taskId}`} class="sr-only">
              Write a comment
            </label>
            <textarea
              id={`pm-comment-${props.taskId}`}
              value={commentDraft.value}
              aria-label="Write a comment"
              rows={2}
              placeholder="Write a comment… Use @handle to mention"
              onInput$={(event) =>
                (commentDraft.value = (
                  event.target as HTMLTextAreaElement
                ).value)
              }
              onKeyDown$={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  submitComment();
                }
              }}
              class="max-h-32 min-h-[52px] w-full resize-y rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2 text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
            />
            <div class="mt-1.5 flex items-center gap-2">
              <span class="text-[11px] text-[var(--text-tertiary)]">
                Markdown · @handle mentions
                {commentBytes > 3500 ? ` · ${commentBytes}/4,000` : ""}
              </span>
              {commentError.value ? (
                <span role="alert" class="text-[11px] text-[var(--danger)]">
                  {commentError.value}
                </span>
              ) : null}
              <Button
                size="sm"
                disabled={!commentDraft.value.trim() || commentBytes > 4000}
                loading={false}
                onClick$={() => submitComment()}
                class="ml-auto"
                aria-label="Post comment"
              >
                Comment
              </Button>
            </div>
          </div>
        ) : (
          <div class="shrink-0 border-t border-[var(--border-subtle)] px-3 py-2.5 text-[12px] text-[var(--text-tertiary)]">
            {props.archived
              ? "This project is archived — comments are read-only."
              : "You don't have permission to comment."}
          </div>
        )}
      </>
    );
  },
);

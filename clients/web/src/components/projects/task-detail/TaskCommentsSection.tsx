/* Task detail comments section: thread list, pending/deleted states, edit/delete, and pagination. */
import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { RichContent } from "~/components/chat/RichContent";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import type {
  CallerPermissions,
  ProjectMember,
  TaskComment,
} from "~/core/projects/types.ts";
import { formatDateTime, formatRelativeTime } from "../ui";
import { authorName } from "./helpers.ts";

export interface TaskCommentsSectionProps {
  commentCount: number;
  comments: TaskComment[];
  commentsNextCursor?: string;
  loadingComments?: boolean;
  members: ProjectMember[];
  viewerId: string;
  archived?: boolean;
  permissions: CallerPermissions;
  onLoadMoreComments$?: QRL<() => void>;
  onUpdateComment$: QRL<
    (commentId: string, bodyMarkdown: string, baseVersion: number) => void
  >;
  onDeleteComment$: QRL<(commentId: string, baseVersion: number) => void>;
}

export const TaskCommentsSection = component$<TaskCommentsSectionProps>(
  (props) => {
    const editingCommentId = useSignal<string | null>(null);
    const commentEditDraft = useSignal("");
    const commentsRef = useSignal<HTMLDivElement>();

    return (
      <>
        {/* Comments */}
        <section
          ref={commentsRef}
          class="mt-4 border-t border-[var(--border-subtle)] pt-3"
        >
          <h3 class="mb-2 font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            Comments{" "}
            {props.commentCount > 0
              ? `(${props.comments.filter((c) => !c.deletedAt).length})`
              : ""}
          </h3>
          {props.commentsNextCursor && props.onLoadMoreComments$ ? (
            <button
              type="button"
              onClick$={() => props.onLoadMoreComments$?.()}
              class="mb-2 inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              Show earlier comments
            </button>
          ) : null}
          {props.loadingComments ? (
            <div aria-busy="true" class="flex flex-col gap-2">
              <div class="pm-skeleton h-12 rounded-[var(--radius-md)]" />
              <div class="pm-skeleton h-12 rounded-[var(--radius-md)]" />
            </div>
          ) : props.comments.length === 0 ? (
            <p class="text-[12.5px] text-[var(--text-tertiary)]">
              No comments yet.
            </p>
          ) : (
            <ol class="flex flex-col gap-3">
              {props.comments.map((comment) => {
                const canEdit =
                  !comment.deletedAt &&
                  comment.authorId === props.viewerId &&
                  !props.archived;
                const canDelete =
                  !comment.deletedAt &&
                  !props.archived &&
                  (comment.authorId === props.viewerId ||
                    props.permissions.moderateComments);
                const editing = editingCommentId.value === comment.id;
                const pending =
                  Boolean(comment.clientCommentId) &&
                  comment.id.startsWith("pending");
                if (comment.deletedAt) {
                  return (
                    <li
                      key={comment.id}
                      class="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-[12px] text-[var(--text-tertiary)] italic"
                    >
                      Comment deleted
                    </li>
                  );
                }
                return (
                  <li
                    key={comment.id}
                    class={cx("group flex gap-2.5", pending && "opacity-65")}
                  >
                    <Avatar
                      name={authorName(comment, props.members)}
                      size="sm"
                      tone="neutral"
                      class="mt-0.5 shrink-0"
                    />
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-baseline gap-1.5">
                        <span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
                          {authorName(comment, props.members)}
                        </span>
                        <span
                          class="text-[11px] text-[var(--text-tertiary)]"
                          title={formatDateTime(comment.createdAt)}
                        >
                          {pending
                            ? "Sending…"
                            : formatRelativeTime(comment.createdAt)}
                        </span>
                        {comment.editedAt ? (
                          <span class="text-[10.5px] text-[var(--text-tertiary)]">
                            (edited)
                          </span>
                        ) : null}
                        <span class="ml-auto flex items-center gap-0.5 opacity-70 group-hover:opacity-100">
                          {canEdit && !editing ? (
                            <button
                              type="button"
                              aria-label="Edit comment"
                              onClick$={() => {
                                editingCommentId.value = comment.id;
                                commentEditDraft.value = comment.bodyMarkdown;
                              }}
                              class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                            >
                              <Icon name="edit" size={12} />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              aria-label="Delete comment"
                              onClick$={() =>
                                props.onDeleteComment$(
                                  comment.id,
                                  comment.version,
                                )
                              }
                              class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                            >
                              <Icon name="trash-2" size={12} />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      {editing ? (
                        <div class="mt-1 flex flex-col gap-1.5">
                          <textarea
                            value={commentEditDraft.value}
                            aria-label="Edit comment"
                            rows={3}
                            onInput$={(event) =>
                              (commentEditDraft.value = (
                                event.target as HTMLTextAreaElement
                              ).value)
                            }
                            class="w-full resize-y rounded-[var(--radius-sm)] border border-[var(--accent-border)] bg-[var(--surface-inset)] px-2 py-1.5 text-[13px] leading-relaxed text-[var(--text-primary)] focus:outline-none"
                          />
                          <div class="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick$={() => (editingCommentId.value = null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick$={() => {
                                const next = commentEditDraft.value.trim();
                                if (
                                  !next ||
                                  commentEditDraft.value ===
                                    comment.bodyMarkdown
                                ) {
                                  editingCommentId.value = null;
                                  return;
                                }
                                props.onUpdateComment$(
                                  comment.id,
                                  commentEditDraft.value,
                                  comment.version,
                                );
                                editingCommentId.value = null;
                              }}
                            >
                              Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div class="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                          <RichContent text={comment.bodyMarkdown} />
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </>
    );
  },
);

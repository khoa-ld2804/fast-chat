/* Live Forum room slice: sortable post feed, new-post composer, optimistic vote/
 * reaction/post/comment actions, nested comment trees and empty/error/loading
 * states. Full-width compact layout; no centered tuck, no chat thread panel. */

import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Skeleton } from "~/components/ui/Skeleton";
import { cx } from "~/components/ui/cx";
import { useForumRoom } from "~/data/forum";
import type { ForumRoomActions, ForumRoomOptions } from "~/data/forum";
import type { ForumError, ForumRoomView as ForumRoomViewModel } from "~/core/forum";
import { NewPostComposer } from "./NewPostComposer";
import { ForumPostCard } from "./PostCard";

export interface ForumRoomViewProps {
  view: ForumRoomViewModel;
  actions: ForumRoomActions;
  roomLabel?: string;
  loading?: boolean;
}

function forumErrorMessage(error: ForumError): string {
  switch (error.reason) {
    case "post_title_too_long":
      return "Post title is too long — max 160 characters.";
    case "invalid_post_title":
      return "Add a title without line breaks or control characters.";
    case "post_body_too_long":
      return "Post body is too long — max 10,000 bytes.";
    case "post_body_invalid":
      return "Post body contains characters that are not allowed.";
    case "too_many_tags":
      return "Use at most 5 tags.";
    case "invalid_tag":
      return "Tags must be 1–24 characters, with no spaces or duplicates.";
    case "comment_body_empty":
      return "Write a reply before posting.";
    case "comment_body_too_long":
      return "Reply is too long — max 4,000 bytes.";
    case "comment_body_invalid":
      return "Reply contains characters that are not allowed.";
    case "max_depth_exceeded":
      return "This thread has reached the maximum reply depth (8).";
    case "post_full":
      return "This post has reached 2,000 comments.";
    case "post_deleted":
    case "comment_deleted":
      return "That content was removed. Replies stay in place.";
    case "not_allowed":
      return "You can only delete your own posts and comments.";
    case "post_not_found":
    case "comment_not_found":
      return "That post or comment no longer exists.";
    default:
      return "Something went wrong. Your draft is safe — try again.";
  }
}

const SortButton = component$<{
  active: boolean;
  label: string;
  hint: string;
  onClick$: QRL<() => void>;
}>((props) => (
  <button
    type="button"
    aria-pressed={props.active}
    aria-label={props.hint}
    title={props.hint}
    onClick$={props.onClick$}
    class={cx(
      "inline-flex h-9 items-center justify-center gap-1 rounded-[var(--radius-sm)] px-3 text-[12px] leading-none font-medium transition-colors duration-150 sm:h-7",
      props.active
        ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
    )}
  >
    {props.label}
  </button>
));

export const ForumRoomView = component$<ForumRoomViewProps>((props) => {
  const { view, actions } = props;
  const roomLabel = props.roomLabel ?? view.roomId;
  const sort = view.sort;

  return (
    <div class="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[var(--surface-0)] text-[var(--text-primary)]">
      <div class="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div class="sticky top-0 z-30 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5 sm:px-5">
          <div class="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              class="grid size-8 shrink-0 place-items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)]"
            >
              <Icon name="message-square" size={15} />
            </span>
            <div class="min-w-0">
              <div class="flex min-w-0 items-center gap-1.5">
                <h1 class="truncate font-display text-[15px] leading-tight font-extrabold tracking-[-0.02em] text-[var(--text-primary)]">
                  Discussions
                </h1>
                <span class="inline-flex h-5 shrink-0 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 font-mono text-[9px] leading-none font-semibold tracking-[0.08em] text-[var(--text-secondary)] uppercase">
                  FORUM
                </span>
              </div>
              <p class="mt-0.5 truncate font-mono text-[10px] leading-tight text-[var(--text-tertiary)]">
                #{roomLabel} · {view.posts.length} {view.posts.length === 1 ? "post" : "posts"}
              </p>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <span class="text-[10.5px] font-medium text-[var(--text-tertiary)]">
              Sort
            </span>
            <div
              role="group"
              aria-label="Sort posts"
              class="inline-flex items-center gap-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-0.5"
            >
              <SortButton
                active={sort === "top"}
                label="Top"
                hint="Sort posts by top score"
                onClick$={() => {
                  actions.onSetSort$("top");
                }}
              />
              <SortButton
                active={sort === "new"}
                label="New"
                hint="Sort posts by newest first"
                onClick$={() => {
                  actions.onSetSort$("new");
                }}
              />
            </div>
          </div>
        </div>

        <div class="flex min-w-0 flex-col gap-3 px-3 py-3.5 sm:gap-4 sm:px-5 sm:py-4">
          <NewPostComposer
            roomLabel={roomLabel}
            onCreatePost$={(input) => actions.onCreatePost$(input)}
          />

          {view.error ? (
            <div
              role="alert"
              class="flex min-w-0 items-start justify-between gap-2 rounded-[var(--radius-lg)] border border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2.5"
            >
              <span class="flex min-w-0 items-start gap-2">
                <Icon
                  name="alert-circle"
                  size={14}
                  class="mt-0.5 shrink-0 text-[var(--danger)]"
                />
                <span class="min-w-0 text-[12px] leading-snug break-words text-[var(--text-primary)]">
                  {forumErrorMessage(view.error)}
                  {view.error.code === "failed_precondition" &&
                  view.error.retryable === false
                    ? " Refresh the feed to catch up."
                    : ""}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                class="h-8 shrink-0"
                onClick$={actions.onClearError$}
              >
                Dismiss
              </Button>
            </div>
          ) : null}

          <div class="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-1">
            <span class="text-[11px] font-medium text-[var(--text-tertiary)]" aria-live="polite">
              {sort === "top" ? "Top scoring first" : "Newest first"}
              {view.pendingPostCount > 0
                ? ` · ${view.pendingPostCount} posting…`
                : ""}
              {view.pendingCommentCount > 0
                ? ` · ${view.pendingCommentCount} ${view.pendingCommentCount === 1 ? "reply" : "replies"} sending…`
                : ""}
            </span>
            <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
              full-width compact feed
            </span>
          </div>

          {props.loading ? (
            <div class="flex min-w-0 flex-col gap-3" aria-label="Loading posts" aria-busy="true">
              {[0, 1].map((index) => (
                <div
                  key={index}
                  class="min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3.5"
                >
                  <div class="flex items-center gap-2">
                    <Skeleton class="size-6 rounded-full" />
                    <Skeleton class="h-3 w-28" />
                  </div>
                  <Skeleton class="mt-3 h-5 w-3/4" />
                  <Skeleton class="mt-2 h-3 w-full" />
                  <Skeleton class="mt-1.5 h-3 w-5/6" />
                </div>
              ))}
            </div>
          ) : view.posts.length === 0 ? (
            <div class="flex min-w-0 flex-col items-center rounded-[var(--radius-xl)] border border-dashed border-[var(--border-strong)] bg-[var(--surface-1)] px-5 py-12 text-center">
              <span
                aria-hidden="true"
                class="grid size-11 place-items-center rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-tertiary)]"
              >
                <Icon name="message-square" size={19} />
              </span>
              <h2 class="mt-3 font-display text-[18px] font-extrabold tracking-[-0.02em] text-[var(--text-primary)]">
                No posts yet
              </h2>
              <p class="mt-1 max-w-[38ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                Start the first conversation in #{roomLabel}. Add a title above, then post it.
              </p>
            </div>
          ) : (
            <div class="flex min-w-0 flex-col gap-3 sm:gap-4">
              {view.posts.map((post) => (
                <ForumPostCard
                  key={post.id}
                  post={post}
                  viewerId={view.viewerId}
                  viewerName={view.viewerName}
                  canModerate={view.canModerate}
                  collapsedIds={view.collapsedIds}
                  actions={actions}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

export interface ForumRoomProps extends ForumRoomOptions {
  roomId: string;
  roomLabel?: string;
}

/** Live forum room slice: controller + view, ready for Workspace mounting. */
export const ForumRoom = component$<ForumRoomProps>((props) => {
  const controller = useForumRoom(props.roomId, {
    viewerId: props.viewerId,
    viewerName: props.viewerName,
    canModerate: props.canModerate,
  });
  return (
    <ForumRoomView
      view={controller.view}
      actions={controller.actions}
      roomLabel={props.roomLabel ?? props.roomId}
    />
  );
});

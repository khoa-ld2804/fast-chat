/* Compact Reddit-style forum post card: author meta, title, safe Markdown body,
 * tag chips, horizontal vote/reaction/comment/share/more footer, and its
 * nested comment tree. Tombstones keep their comment tree. */

import {
  $,
  component$,
  useId,
  useOnDocument,
  useSignal,
  useVisibleTask$,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { cx, focusRing } from "~/components/ui/cx";
import type { ForumRoomActions } from "~/data/forum";
import { validateCommentBody, type ForumPostView } from "~/core/forum";
import { MarkdownEditor } from "../documents/MarkdownEditor";
import { SafeMarkdown } from "../documents/SafeMarkdown";
import { CommentNode } from "./CommentNode";
import { ReactionBar } from "./ReactionBar";
import { VoteControl } from "./VoteControl";

export interface ForumPostCardProps {
  post: ForumPostView;
  viewerId: string;
  viewerName: string;
  canModerate: boolean;
  collapsedIds: readonly string[];
  actions: ForumRoomActions;
}

export const ForumPostCard = component$<ForumPostCardProps>((props) => {
  const post = props.post;
  const menuOpen = useSignal(false);
  const shareStatus = useSignal("");
  const rootRef = useSignal<HTMLElement>();
  const commentOpen = useSignal(false);
  const commentText = useSignal("");
  const commentError = useSignal("");
  const commentEditorId = useId();

  const submitComment = $(() => {
    const body = commentText.value;
    const error = validateCommentBody(body);
    if (error) {
      commentError.value =
        error.reason === "comment_body_empty"
          ? "Write a comment before posting."
          : error.reason === "comment_body_too_long"
            ? "Comment is too long — max 4,000 bytes."
            : "Comment contains characters that are not allowed.";
      return;
    }
    props.actions.onCreateComment$({
      postId: props.post.id,
      parentId: null,
      bodyMarkdown: body,
    });
    commentText.value = "";
    commentError.value = "";
    commentOpen.value = false;
  });

  useOnDocument(
    "keydown",
    $((event) => {
      if (menuOpen.value && (event as KeyboardEvent).key === "Escape") {
        menuOpen.value = false;
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      if (!menuOpen.value) return;
      const target = event.target;
      const menu = rootRef.value?.querySelector("[data-post-menu]");
      if (target instanceof Node && menu && !menu.contains(target)) {
        menuOpen.value = false;
      }
    }),
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const status = track(() => shareStatus.value);
    if (!status) return;
    const timer = window.setTimeout(() => {
      shareStatus.value = "";
    }, 1600);
    cleanup(() => window.clearTimeout(timer));
  });

  const share = $(async () => {
    const id = props.post.id;
    let ok = false;
    try {
      if (typeof window !== "undefined" && navigator.clipboard?.writeText) {
        const base = window.location.href.split("#")[0] ?? "";
        await navigator.clipboard.writeText(`${base}#post-${id}`);
        ok = true;
      }
    } catch {
      ok = false;
    }
    shareStatus.value = ok ? "Link copied" : "Could not copy link";
  });

  const canDelete = !post.pending && (post.authorId === props.viewerId || props.canModerate);
  const commentsLabel = `${post.commentCount} ${post.commentCount === 1 ? "comment" : "comments"}`;
  const commentsUnloaded = post.comments.length === 0 && post.commentCount > 0;
  const commentLinkClass = cx(
    "inline-flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] sm:h-6",
    focusRing,
  );
  const loadComments = $(() => {
    props.actions.onLoadComments$(post.id);
  });

  if (post.deleted) {
    return (
      <article
        id={`post-${post.id}`}
        data-post-id={post.id}
        aria-label="Removed post"
        class="min-w-0 max-w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 sm:p-4"
      >
        <div class="flex min-w-0 items-start gap-2">
          <span
            aria-hidden="true"
            class="mt-px grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-[var(--border-subtle)] text-[var(--text-tertiary)]"
          >
            <Icon name="trash-2" size={12} />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="text-[12px] leading-none font-semibold text-[var(--text-tertiary)]">
                [deleted]
              </span>
              <span class="font-mono text-[10px] leading-none tabular-nums text-[var(--text-tertiary)]">
                {post.createdAtLabel}
              </span>
            </div>
            <p class="mt-1 text-[13px] leading-snug text-[var(--text-tertiary)]">
              Post removed by its author. {commentsLabel} stay below.
            </p>
          </div>
        </div>
        {post.comments.length > 0 ? (
          <CommentTree
            post={post}
            viewerId={props.viewerId}
            viewerName={props.viewerName}
            canModerate={props.canModerate}
            collapsedIds={props.collapsedIds}
            actions={props.actions}
          />
        ) : commentsUnloaded ? (
          <section
            id={`comments-${post.id}`}
            aria-label={`Comments on ${post.title || "removed post"}`}
            class="mt-2 min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 sm:p-3.5"
          >
            <Button variant="ghost" size="sm" onClick$={loadComments}>
              {post.commentCount === 1 ? "View 1 comment" : `View ${post.commentCount} comments`}
            </Button>
          </section>
        ) : null}
      </article>
    );
  }

  return (
    <div id={`post-${post.id}`} data-post-id={post.id} class="min-w-0 max-w-full">
      <article
        ref={rootRef}
        class={cx(
          "relative min-w-0 max-w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 transition-colors duration-150 sm:p-4",
          post.pending && "opacity-80",
        )}
        aria-busy={post.pending ? "true" : undefined}
      >
        <div class="flex min-w-0 items-start gap-2">
          <Avatar name={post.authorName} size={24} class="mt-px" />
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="text-[12px] leading-none font-semibold text-[var(--text-primary)]">
                {post.authorName}
              </span>
              <span class="font-mono text-[10px] leading-none tabular-nums text-[var(--text-tertiary)]">
                {post.createdAtLabel}
              </span>
              {post.pinned ? (
                <span class="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] leading-none font-semibold text-[var(--accent-text)]">
                  <Icon name="pin" size={10} />
                  Pinned
                </span>
              ) : null}
              {post.pending ? (
                <span class="font-mono text-[9.5px] leading-none text-[var(--text-tertiary)]">
                  posting…
                </span>
              ) : null}
            </div>
            <h3 class="mt-1.5 font-display text-[20px] leading-[1.08] font-extrabold tracking-[-0.03em] break-words text-[var(--text-primary)] sm:text-[22px]">
              {post.title}
            </h3>
            {post.bodyMarkdown.trim().length > 0 ? (
              <div class="mt-1.5 min-w-0 text-[var(--text-secondary)]">
                <SafeMarkdown source={post.bodyMarkdown} density="compact" />
              </div>
            ) : null}
            {post.tags.length > 0 ? (
              <div class="mt-2 flex flex-wrap items-center gap-1.5">
                {post.tags.map((tag) => (
                  <span
                    key={tag}
                    class="inline-flex h-6 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2.5 text-[10.5px] leading-none font-medium text-[var(--text-secondary)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}

            <div class="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1.5">
              <VoteControl
                score={post.score}
                vote={post.myVote}
                label={`post by ${post.authorName}`}
                onVote$={(value) => {
                  props.actions.onSetVote$("post", post.id, post.id, value);
                }}
              />
              <ReactionBar
                reactions={post.reactions}
                label={`post by ${post.authorName}`}
                onToggle$={(emoji) => {
                  props.actions.onToggleReaction$("post", post.id, post.id, emoji);
                }}
              />
              {commentsUnloaded ? (
                <button
                  type="button"
                  aria-label={`Load ${commentsLabel} on ${post.title}`}
                  title="Load comments"
                  onClick$={loadComments}
                  class={commentLinkClass}
                >
                  <Icon name="message-square" size={13} />
                  <span class="font-mono text-[10.5px] tabular-nums">
                    {post.commentCount}
                  </span>
                </button>
              ) : (
                <a
                  href={`#comments-${post.id}`}
                  aria-label={`${commentsLabel} on ${post.title}`}
                  title="Jump to comments"
                  class={commentLinkClass}
                >
                  <Icon name="message-square" size={13} />
                  <span class="font-mono text-[10.5px] tabular-nums">
                    {post.commentCount}
                  </span>
                </a>
              )}
              {post.commentCount > 0 ? (
                <span class="hidden items-center gap-1 text-[11px] text-[var(--text-tertiary)] sm:inline-flex">
                  <Icon name="reply" size={12} />
                  {post.commentCount === 1 ? "1 reply" : "thread active"}
                </span>
              ) : (
                <span class="hidden text-[11px] text-[var(--text-tertiary)] sm:inline">
                  No replies yet
                </span>
              )}
              <button
                type="button"
                aria-expanded={commentOpen.value}
                aria-controls={commentOpen.value ? commentEditorId : undefined}
                onClick$={() => {
                  commentOpen.value = !commentOpen.value;
                  commentError.value = "";
                }}
                class={cx(
                  "inline-flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] sm:h-6",
                  focusRing,
                  commentOpen.value && "text-[var(--accent-text)]",
                )}
              >
                <Icon name="reply" size={13} />
                Comment
              </button>
              <span class="ml-auto flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label={`Copy link to post by ${post.authorName}`}
                  title="Copy link"
                  onClick$={share}
                  class={cx(
                    "grid size-8 place-items-center rounded-full text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] sm:size-6",
                    focusRing,
                  )}
                >
                  <Icon name="share" size={13} />
                </button>
                <span class="relative inline-flex" data-post-menu="true">
                  <button
                    type="button"
                    aria-label={`More actions for post by ${post.authorName}`}
                    aria-expanded={menuOpen.value}
                    aria-haspopup="menu"
                    title="More actions"
                    onClick$={() => {
                      menuOpen.value = !menuOpen.value;
                    }}
                    class={cx(
                      "grid size-8 place-items-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] sm:size-6",
                      focusRing,
                      menuOpen.value && "bg-[var(--surface-2)] text-[var(--text-primary)]",
                    )}
                  >
                    <Icon name="more-horizontal" size={14} />
                  </button>
                  {menuOpen.value ? (
                    <span
                      role="menu"
                      aria-label="Post actions"
                      class="ui-pop-in absolute top-full right-0 z-30 mt-1 flex min-w-[168px] flex-col rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-2)]"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick$={() => {
                          menuOpen.value = false;
                          share();
                        }}
                        class={cx(
                          "flex h-9 items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-2)]",
                          focusRing,
                        )}
                      >
                        <Icon name="share" size={13} class="text-[var(--text-tertiary)]" />
                        Copy link
                      </button>
                      {canDelete ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick$={() => {
                            menuOpen.value = false;
                            props.actions.onDeletePost$(post.id);
                          }}
                          class={cx(
                            "flex h-9 items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-left text-[12px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)]",
                            focusRing,
                          )}
                        >
                          <Icon name="trash-2" size={13} />
                          Delete post
                        </button>
                      ) : null}
                    </span>
                  ) : null}
                </span>
              </span>
            </div>
            <p class="sr-only" aria-live="polite">
              {shareStatus.value}
            </p>
            {shareStatus.value ? (
              <p class="mt-1 text-right text-[10.5px] text-[var(--text-tertiary)]">
                {shareStatus.value}
              </p>
            ) : null}
            {commentOpen.value ? (
              <div
                id={commentEditorId}
                class="mt-2.5 min-w-0 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)]"
              >
                <MarkdownEditor
                  id={`comment-${post.id}`}
                  value={commentText.value}
                  onInput$={(value) => {
                    commentText.value = value;
                    if (commentError.value) commentError.value = "";
                  }}
                  label={`Comment on ${post.title}`}
                  placeholder="Add a comment with Markdown…"
                  textareaClass="min-h-[76px]"
                />
                {commentError.value ? (
                  <p
                    role="alert"
                    class="border-t border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-1.5 text-[11.5px] text-[var(--text-primary)]"
                  >
                    {commentError.value}
                  </p>
                ) : null}
                <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-2.5 py-1.5">
                  <span class="text-[10.5px] text-[var(--text-tertiary)]">
                    Commenting as {props.viewerName}
                  </span>
                  <div class="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      class="h-9 sm:h-8"
                      onClick$={() => {
                        commentOpen.value = false;
                        commentError.value = "";
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      class="h-9 sm:h-8"
                      disabled={commentText.value.trim().length === 0}
                      onClick$={submitComment}
                    >
                      Comment
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </article>
      {post.comments.length > 0 ? (
        <CommentTree
          post={post}
          viewerId={props.viewerId}
          viewerName={props.viewerName}
          canModerate={props.canModerate}
          collapsedIds={props.collapsedIds}
          actions={props.actions}
        />
      ) : commentsUnloaded ? (
        <section
          id={`comments-${post.id}`}
          aria-label={`Comments on ${post.title || "removed post"}`}
          class="mt-2 min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 sm:p-3.5"
        >
          <Button variant="ghost" size="sm" onClick$={loadComments}>
            {post.commentCount === 1 ? "View 1 comment" : `View ${post.commentCount} comments`}
          </Button>
        </section>
      ) : null}
    </div>
  );
});

const CommentTree = component$<ForumPostCardProps>((props) => {
  const post = props.post;
  return (
    <section
      id={`comments-${post.id}`}
      aria-label={`Comments on ${post.title || "removed post"}`}
      class="mt-2 min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 sm:p-3.5"
    >
      <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div class="flex items-center gap-1.5">
          <Icon name="message-square" size={13} class="text-[var(--text-tertiary)]" />
          <span class="text-[12px] font-semibold text-[var(--text-primary)]">
            {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
          </span>
          <span class="text-[10.5px] text-[var(--text-tertiary)]">
            · Oldest first
          </span>
        </div>
        <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
          tree depth cap 8
        </span>
      </div>
      <ul class="m-0 mt-2.5 flex list-none flex-col gap-2.5 p-0">
        {post.comments.map((comment) => (
          <li key={comment.id} class="min-w-0">
            <CommentNode
              comment={comment}
              depth={0}
              postId={post.id}
              viewerId={props.viewerId}
              canModerate={props.canModerate}
              collapsedIds={props.collapsedIds}
              actions={props.actions}
            />
          </li>
        ))}
      </ul>
    </section>
  );
});

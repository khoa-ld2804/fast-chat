/** Recursive forum comment node with replies, collapse connectors and inline reply composer. */

import {
  $,
  component$,
  useId,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "../Avatar";
import { Button } from "../Button";
import { cx, focusRing } from "../cx";
import { MAX_VISUAL_DEPTH } from "./forumData";
import { drawConnectorGeometry } from "./forumConnectorGeometry";
import { actionButton, CONNECTOR_LINES, CONNECTOR_PATH } from "./forumStyles";
import type { ForumComment } from "./forumTypes";
import { ReactionBar } from "./ReactionBar";
import { VoteControl } from "./VoteControl";

function countReplies(list: ForumComment[]): number {
  return list.reduce(
    (sum, reply) => sum + 1 + countReplies(reply.replies ?? []),
    0,
  );
}

/** Reddit-style recursive comment: avatar header, inline best-answer highlight, vote/reaction action row, and clickable curved elbow connectors that collapse/expand the branch. */
export const CommentNode = component$<{
  comment: ForumComment;
  depth: number;
  onReply$: QRL<() => void>;
  onEvent$?: QRL<(message: string) => void>;
}>((props) => {
  const collapsed = useSignal(false);
  const replying = useSignal(false);
  const replyText = useSignal("");
  const added = useSignal<ForumComment[]>([]);
  const branchId = useId();
  const connectorRef = useSignal<HTMLButtonElement>();

  const submitReply = $(() => {
    const text = replyText.value.trim();
    if (!text) return;
    added.value = [
      ...added.value,
      {
        id: `${props.comment.id}-reply-${added.value.length + 1}`,
        author: "You",
        time: "now",
        body: text,
        score: 1,
        order: added.value.length + 100,
      },
    ];
    replyText.value = "";
    replying.value = false;
    collapsed.value = false;
    props.onReply$();
  });

  const replies = [...(props.comment.replies ?? []), ...added.value];
  const hiddenCount = countReplies(replies);
  const hasReplies = replies.length > 0;
  const indentsChildren = props.depth < MAX_VISUAL_DEPTH;
  const capped = props.depth >= MAX_VISUAL_DEPTH;

  const toggleLabel = `${collapsed.value ? "Expand" : "Collapse"} replies to ${props.comment.author}`;

  const toggleCollapse = $(() => {
    collapsed.value = !collapsed.value;
    props.onEvent$?.(collapsed.value ? "branch collapsed" : "branch expanded");
  });

  // Each parent → direct-reply edge is its own standalone path with one
  // unbranched M subpath: distinct avatar-rim origin, own lane, measured
  // from layout; no shared trunk or branching T-junctions.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => collapsed.value);
    track(() => added.value.length);
    track(() => connectorRef.value);
    const button = connectorRef.value;
    const root = button?.parentElement;
    if (!button || !root) return;
    const flat = button.dataset.flat === "true";
    let raf = 0;
    let alive = true;
    const draw = () => {
      raf = 0;
      if (!alive || !button.isConnected) return;
      drawConnectorGeometry(button, root, flat, collapsed.value);
    };
    const schedule = () => {
      if (alive && !raf) raf = requestAnimationFrame(draw);
    };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(root);
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", schedule);
    document.fonts?.ready.then(schedule);
    cleanup(() => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", schedule);
    });
  });

  const connectorPaths = collapsed.value ? 1 : replies.length;
  const connector = hasReplies ? (
    <button
      ref={connectorRef}
      type="button"
      data-forum-trunk-control="true"
      data-flat={indentsChildren ? undefined : "true"}
      aria-expanded={!collapsed.value}
      aria-controls={branchId}
      aria-label={toggleLabel}
      title={collapsed.value ? "Expand replies" : "Collapse replies"}
      onClick$={toggleCollapse}
      class={cx(
        "forum-connector group absolute top-[23px] cursor-pointer rounded-sm",
        indentsChildren
          ? "left-[11px] z-10 w-[30px] -translate-x-1/2"
          : "left-[-12px] w-[44px]",
        focusRing,
      )}
    >
      <span aria-hidden="true" class={CONNECTOR_LINES}>
        {Array.from({ length: connectorPaths }, (_, index) => (
          <svg
            key={collapsed.value ? "collapsed" : (replies[index]?.id ?? index)}
            width="30"
            height="16"
            aria-hidden="true"
            class="pointer-events-none absolute left-0 top-0 overflow-visible"
          >
            <path class={cx("forum-connector-path", CONNECTOR_PATH)} d="" />
          </svg>
        ))}
      </span>
    </button>
  ) : null;

  const branch = hasReplies ? (
    indentsChildren ? (
      <div
        id={branchId}
        class={cx(
          "forum-branch relative ml-[11px] pl-[15px]",
          collapsed.value ? "mt-1.5 h-6" : "mt-1.5 flex flex-col gap-2",
        )}
      >
        {collapsed.value ? (
          <button
            type="button"
            data-forum-hidden-count="true"
            aria-expanded={false}
            aria-controls={branchId}
            aria-label={toggleLabel}
            title="Expand replies"
            onClick$={toggleCollapse}
            class={cx(
              "forum-hidden-count absolute left-4 top-0 flex h-6 cursor-pointer items-center rounded-sm text-[11px] font-medium text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)]",
              focusRing,
            )}
          >
            {hiddenCount} {hiddenCount === 1 ? "reply" : "replies"} hidden
          </button>
        ) : (
          replies.map((reply) => (
            <div key={reply.id} class="forum-reply relative min-w-0 max-w-full">
              <CommentNode
                comment={reply}
                depth={props.depth + 1}
                onReply$={props.onReply$}
                onEvent$={props.onEvent$}
              />
            </div>
          ))
        )}
      </div>
    ) : (
      <div
        id={branchId}
        class={cx(
          "forum-branch-flat relative mt-1.5",
          collapsed.value ? "h-6" : "flex flex-col gap-2.5",
        )}
      >
        {collapsed.value ? (
          <button
            type="button"
            data-forum-hidden-count="true"
            aria-expanded={false}
            aria-controls={branchId}
            aria-label={toggleLabel}
            title="Expand replies"
            onClick$={toggleCollapse}
            class={cx(
              "forum-hidden-count absolute left-px top-0 flex h-6 cursor-pointer items-center rounded-sm text-[11px] font-medium text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)]",
              focusRing,
            )}
          >
            {hiddenCount} {hiddenCount === 1 ? "reply" : "replies"} hidden
          </button>
        ) : (
          replies.map((reply) => (
            <div key={reply.id} class="forum-flat-reply relative min-w-0 max-w-full">
              <CommentNode
                comment={reply}
                depth={props.depth + 1}
                onReply$={props.onReply$}
                onEvent$={props.onEvent$}
              />
            </div>
          ))
        )}
      </div>
    )
  ) : null;

  if (props.comment.deleted) {
    return (
      <div
        data-comment-id={props.comment.id}
        class="forum-comment group/trunk relative min-w-0 max-w-full"
      >
        <div class="forum-comment-row relative flex min-w-0 items-start gap-2">
          <span
            aria-hidden="true"
            class="mt-px grid size-[22px] shrink-0 place-items-center rounded-full border border-dashed border-[var(--border-subtle)] text-[var(--text-tertiary)]"
          >
            <Icon name="trash-2" size={11} />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span class="text-[11.5px] leading-none font-semibold text-[var(--text-tertiary)]">
                [deleted]
              </span>
              <span class="font-mono text-[10px] leading-none tabular-nums text-[var(--text-tertiary)]">
                {props.comment.time}
              </span>
            </div>
            <p class="mt-0.5 text-[12px] leading-snug text-[var(--text-tertiary)]">
              Comment removed by its author. Replies stay in place.
            </p>
          </div>
        </div>
        {connector}
        {branch}
      </div>
    );
  }

  return (
    <div
      data-comment-id={props.comment.id}
      class="forum-comment group/trunk relative min-w-0 max-w-full"
    >
      <div class="forum-comment-row relative flex min-w-0 items-start gap-2">
        <Avatar name={props.comment.author} size={22} class="mt-px" />
        <div
          class="min-w-0 flex-1"
          style={
            props.comment.best
              ? {
                  backgroundColor:
                    "color-mix(in srgb, var(--accent-soft) 22%, var(--surface-1))",
                  borderRadius: "var(--radius-sm)",
                  padding: "4px 8px",
                }
              : undefined
          }
        >
          <div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span class="text-[12px] leading-tight font-semibold text-[var(--text-primary)]">
              {props.comment.author}
            </span>
            <span class="font-mono text-[10px] leading-tight tabular-nums text-[var(--text-tertiary)]">
              {props.comment.time}
            </span>
            {props.comment.best ? (
              <span class="inline-flex items-center gap-1 text-[10.5px] leading-none font-semibold text-[var(--accent-text)]">
                <Icon name="check" size={11} strokeWidth={2.5} />
                Best answer
              </span>
            ) : null}
            {capped ? (
              <span class="text-[10px] leading-none text-[var(--text-tertiary)]">
                Depth cap {MAX_VISUAL_DEPTH}
              </span>
            ) : null}
          </div>

          <p class="mt-0.5 min-w-0 break-words whitespace-pre-wrap text-[12.5px] leading-snug text-[var(--text-primary)]">
            {props.comment.body}
          </p>

          <div
            class={cx(
              "flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1",
              props.comment.best ? "mt-1" : "mt-1.5",
            )}
          >
            <VoteControl
              score={props.comment.score}
              label={`comment by ${props.comment.author}`}
              onVote$={(score) => props.onEvent$?.(`comment vote, score ${score}`)}
            />
            <ReactionBar
              initial={props.comment.reactions ?? []}
              label={`comment by ${props.comment.author}`}
              onReact$={(emoji, active) =>
                props.onEvent$?.(
                  `comment reaction ${emoji} ${active ? "added" : "removed"}`,
                )
              }
            />
            <button
              type="button"
              aria-expanded={replying.value}
              onClick$={() => {
                replying.value = !replying.value;
              }}
              class={cx(
                actionButton,
                replying.value && "text-[var(--accent-text)]",
              )}
            >
              <Icon name="message-square" size={13} />
              Reply
            </button>
            <button
              type="button"
              aria-label={`Share comment by ${props.comment.author}`}
              title="Share comment"
              onClick$={() => props.onEvent$?.("comment share opened")}
              class={cx(
                "grid size-6 place-items-center rounded-full text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="share" size={13} />
            </button>
            <button
              type="button"
              aria-label={`More actions for comment by ${props.comment.author}`}
              title="More actions"
              class={cx(
                "grid size-6 place-items-center rounded-full text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="more-horizontal" size={14} />
            </button>
          </div>

          {replying.value ? (
            <div class="ui-toast mt-1.5 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-0)] p-2 focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[color:var(--focus-ring)]">
              <textarea
                rows={2}
                maxLength={600}
                value={replyText.value}
                aria-label={`Reply to ${props.comment.author}`}
                placeholder={`Reply to ${props.comment.author}…`}
                onInput$={(event) => {
                  replyText.value = (event.target as HTMLTextAreaElement).value;
                }}
                onKeyDown$={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.isComposing
                  ) {
                    // eslint-disable-next-line qwik/no-async-prevent-default
                    event.preventDefault();
                    submitReply();
                  }
                }}
                class="block w-full resize-none bg-transparent px-1.5 pt-0.5 text-[12.5px] leading-snug text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
              />
              <div class="mt-1 flex flex-wrap items-center justify-between gap-2">
                <span class="px-1.5 text-[10px] text-[var(--text-tertiary)]">
                  Enter sends; Shift+Enter for a new line
                </span>
                <div class="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick$={() => {
                      replying.value = false;
                      replyText.value = "";
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={replyText.value.trim().length === 0}
                    onClick$={() => submitReply()}
                  >
                    Reply
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {connector}
      {branch}
    </div>
  );
});

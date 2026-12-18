/* Reddit-style recursive comment tree with standalone curved elbow connectors.
 * Visual cap: indents stop at depth 4 (depth index 3); deeper replies flatten
 * with a "Continue thread" affordance. Tombstones keep their children. */

import {
  $,
  component$,
  useId,
  useSignal,
  useVisibleTask$,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { cx, focusRing } from "~/components/ui/cx";
import type { ForumRoomActions } from "~/data/forum";
import {
  validateCommentBody,
  type ForumCommentView,
} from "~/core/forum";
import { MarkdownEditor } from "../documents/MarkdownEditor";
import { SafeMarkdown } from "../documents/SafeMarkdown";
import { ReactionBar } from "./ReactionBar";
import { VoteControl } from "./VoteControl";

const MAX_VISUAL_DEPTH = 3;
const actionButton = `inline-flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] sm:h-6 ${focusRing}`;

const CONNECTOR_LINES = [
  "forum-connector-lines pointer-events-none absolute inset-0 block",
  "text-[var(--border-strong)] opacity-[0.55] transition-[color,opacity] duration-150",
  "group-hover:text-[var(--accent-border)] group-hover:opacity-100",
  "group-focus-visible:text-[var(--accent-border)] group-focus-visible:opacity-100",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:hover]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch>[data-forum-hidden-count]:hover]/trunk:opacity-100",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:focus-visible]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch>[data-forum-hidden-count]:focus-visible]/trunk:opacity-100",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:hover]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch-flat>[data-forum-hidden-count]:hover]/trunk:opacity-100",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:focus-visible]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch-flat>[data-forum-hidden-count]:focus-visible]/trunk:opacity-100",
].join(" ");

const CONNECTOR_PATH = [
  "forum-connector-path fill-none stroke-current stroke-1 transition-[stroke-width] duration-150",
  "group-hover:[stroke-width:1.5px]",
  "group-focus-visible:[stroke-width:1.5px]",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:hover]/trunk:[stroke-width:1.5px]",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:focus-visible]/trunk:[stroke-width:1.5px]",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:hover]/trunk:[stroke-width:1.5px]",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:focus-visible]/trunk:[stroke-width:1.5px]",
].join(" ");

function countReplies(list: readonly ForumCommentView[]): number {
  return list.reduce(
    (sum, reply) => sum + 1 + countReplies(reply.replies),
    0,
  );
}

export interface CommentNodeProps {
  comment: ForumCommentView;
  depth: number;
  postId: string;
  viewerId: string;
  canModerate: boolean;
  collapsedIds: readonly string[];
  actions: ForumRoomActions;
}

export const CommentNode = component$<CommentNodeProps>((props) => {
  const collapsed = props.collapsedIds.includes(props.comment.id);
  const replying = useSignal(false);
  const replyText = useSignal("");
  const replyError = useSignal("");
  const branchId = useId();
  const connectorRef = useSignal<HTMLButtonElement>();
  const branchRef = useSignal<HTMLDivElement>();
  const replyEditorId = useId();

  const replies = props.comment.replies;
  const hasReplies = replies.length > 0;
  const hiddenCount = countReplies(replies);
  const indentsChildren = props.depth < MAX_VISUAL_DEPTH;
  const capped = props.depth >= MAX_VISUAL_DEPTH;
  const toggleLabel = `${collapsed ? "Expand" : "Collapse"} replies to ${props.comment.authorName}`;

  const toggleCollapse = $(() => {
    props.actions.onToggleCollapse$(props.comment.id);
  });

  const continueThread = $(() => {
    if (collapsed) props.actions.onToggleCollapse$(props.comment.id);
    branchRef.value?.scrollIntoView({ block: "center", behavior: "smooth" });
  });

  const submitReply = $(() => {
    const body = replyText.value;
    const error = validateCommentBody(body);
    if (error) {
      replyError.value =
        error.reason === "comment_body_empty"
          ? "Write a reply before posting."
          : error.reason === "comment_body_too_long"
            ? "Reply is too long — max 4,000 bytes."
            : "Reply contains characters that are not allowed.";
      return;
    }
    props.actions.onCreateComment$({
      postId: props.postId,
      parentId: props.comment.id,
      bodyMarkdown: body,
    });
    replyText.value = "";
    replyError.value = "";
    replying.value = false;
    if (collapsed) props.actions.onToggleCollapse$(props.comment.id);
  });

  // One standalone unbranched subpath per direct-reply edge: distinct
  // avatar-rim origin, own lane, measured from layout; no shared trunks.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => props.collapsedIds.includes(props.comment.id));
    track(() => replies.length);
    track(() => props.comment.bodyMarkdown.length);
    track(() => connectorRef.value);
    track(() => branchRef.value?.offsetHeight);
    const button = connectorRef.value;
    const root = button?.parentElement;
    if (!button || !root) return;
    const flat = button.dataset.flat === "true";
    const base = 23;
    const overlap = 2;
    let raf = 0;
    let alive = true;
    const round = (n: number) => Math.round(n * 100) / 100;
    const setGeometry = (ds: string[], h: number) => {
      const paths = Array.from(
        button.querySelectorAll<SVGPathElement>(".forum-connector-path"),
      );
      const svgs = Array.from(button.querySelectorAll<SVGSVGElement>("svg"));
      paths.forEach((path, i) => path.setAttribute("d", ds[i] ?? ""));
      for (const svg of svgs) svg.setAttribute("height", String(h));
      button.style.height = `${h}px`;
    };
    const draw = () => {
      raf = 0;
      if (!alive || !button.isConnected) return;
      const rootRect = root.getBoundingClientRect();
      const origin = button.getBoundingClientRect();
      const scale = button.offsetWidth > 0 ? origin.width / button.offsetWidth : 1;
      const localTop = (rect: DOMRect) => (rect.top - rootRect.top) / scale;
      const localBottom = (rect: DOMRect) => (rect.bottom - rootRect.top) / scale;
      const localLeft = (rect: DOMRect) => (rect.left - origin.left) / scale;
      const parentAva = root
        .querySelector<HTMLElement>(":scope > .forum-comment-row > span:first-child")
        ?.getBoundingClientRect();
      const avatarX = parentAva
        ? round(localLeft(parentAva) + parentAva.width / (2 * scale))
        : 15;
      const avatarY = parentAva
        ? round(localTop(parentAva) + parentAva.height / (2 * scale) - base)
        : -11;
      const avatarR = parentAva ? parentAva.width / (2 * scale) : 11;
      const avatarRimY = (x: number) =>
        round(avatarY + Math.sqrt(Math.max(0, avatarR ** 2 - (x - avatarX) ** 2)));
      const isCollapsed = button.getAttribute("aria-expanded") === "false";
      const hidden = root.querySelector<HTMLElement>(
        ":scope > .forum-branch > [data-forum-hidden-count], :scope > .forum-branch-flat > [data-forum-hidden-count]",
      );
      if (isCollapsed && hidden) {
        const end = round(localBottom(hidden.getBoundingClientRect()) - 6 - base);
        if (end <= 2) return setGeometry([], 0);
        if (!flat) {
          return setGeometry(
            [`M${avatarX} ${-overlap} V${end}`],
            Math.ceil(end + 2),
          );
        }
        const branchRect = hidden.parentElement?.getBoundingClientRect() ?? rootRect;
        const endX = round(localLeft(branchRect));
        const lane = round(endX - 2);
        const startX = round(avatarX - 2);
        const startY = round(avatarRimY(startX) - overlap);
        const shoulderY = round(startY + 11);
        return setGeometry(
          [`M${startX} ${startY} Q${lane} ${startY} ${lane} ${shoulderY} V${end}`],
          Math.ceil(end + 2),
        );
      }
      const wraps = Array.from(
        root.querySelectorAll<HTMLElement>(
          flat
            ? ":scope > .forum-branch-flat > .forum-flat-reply"
            : ":scope > .forum-branch > .forum-reply",
        ),
      );
      if (!wraps.length) return setGeometry([], 0);
      const rects = wraps.map((w) => w.getBoundingClientRect());
      const ys = rects.map((r) => round(localTop(r) - base));
      const lastY = ys[ys.length - 1]!;
      const endX = round(localLeft(rects[0]!));
      const count = ys.length;
      if (flat) {
        const step = count > 1 ? 6 / (count - 1) : 0;
        const ds = ys.map((y, i) => {
          const lane = round(endX - 2 - i * step);
          const startX = round(avatarX - 2 - i * step);
          const startY = round(avatarRimY(startX) - overlap);
          const shoulderY = round(startY + 11);
          const endY = round(y + 12);
          const radius = round(
            Math.min(7.5, endX - lane, Math.max(0, endY - shoulderY - 1)),
          );
          return `M${startX} ${startY} Q${lane} ${startY} ${lane} ${shoulderY} V${round(endY - radius)} Q${lane} ${endY} ${round(lane + radius)} ${endY} H${round(endX + overlap)}`;
        });
        return setGeometry(ds, Math.ceil(lastY + 15));
      }
      const laneStep = count > 1 ? Math.min(8, 18 / (count - 1)) : 0;
      const ds = ys.map((y, i) => {
        const lane = round(avatarX + ((count - 1) / 2 - i) * laneStep);
        const startY = round(avatarRimY(lane) - overlap);
        const endY = round(y + 12);
        const radius = round(Math.min(7.5, endX - lane));
        return `M${lane} ${startY} V${round(endY - radius)} Q${lane} ${endY} ${round(lane + radius)} ${endY} H${round(endX + overlap)}`;
      });
      return setGeometry(ds, Math.ceil(lastY + 15));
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
  }, { strategy: "document-ready" });

  const connectorPaths = collapsed ? 1 : replies.length;
  const connector = hasReplies ? (
    <button
      ref={connectorRef}
      type="button"
      data-forum-trunk-control="true"
      data-flat={indentsChildren ? undefined : "true"}
      aria-expanded={!collapsed}
      aria-controls={branchId}
      aria-label={toggleLabel}
      title={collapsed ? "Expand replies" : "Collapse replies"}
      onClick$={toggleCollapse}
      class={cx(
        "forum-connector group absolute top-[23px] cursor-pointer rounded-sm",
        indentsChildren
          ? "left-[11px] z-10 w-[30px] -translate-x-1/2"
          : "left-[-12px] z-10 w-[44px]",
        focusRing,
      )}
    >
      <span aria-hidden="true" class={CONNECTOR_LINES}>
        {Array.from({ length: connectorPaths }, (_, index) => (
          <svg
            key={collapsed ? "collapsed" : (replies[index]?.id ?? index)}
            width="30"
            height="16"
            aria-hidden="true"
            class="pointer-events-none absolute top-0 left-0 overflow-visible"
          >
            <path class={CONNECTOR_PATH} d="" />
          </svg>
        ))}
      </span>
    </button>
  ) : null;

  const branch = hasReplies ? (
    indentsChildren ? (
      <div
        ref={branchRef}
        id={branchId}
        class={cx(
          "forum-branch relative ml-[11px] pl-[15px]",
          collapsed ? "mt-1.5 h-6" : "mt-1.5 flex flex-col gap-2",
        )}
      >
        {collapsed ? (
          <button
            type="button"
            data-forum-hidden-count="true"
            aria-expanded={false}
            aria-controls={branchId}
            aria-label={toggleLabel}
            title="Expand replies"
            onClick$={toggleCollapse}
            class={cx(
              "forum-hidden-count absolute top-0 left-4 flex h-6 cursor-pointer items-center rounded-sm text-[11px] font-medium text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)]",
              focusRing,
            )}
          >
            {hiddenCount} {hiddenCount === 1 ? "reply" : "replies"} hidden
          </button>
        ) : (
          replies.map((reply) => (
            <div key={reply.id} class="forum-reply relative min-w-0 max-w-full">
              <ul class="m-0 list-none p-0">
                <li class="min-w-0">
                  <CommentNode
                    comment={reply}
                    depth={props.depth + 1}
                    postId={props.postId}
                    viewerId={props.viewerId}
                    canModerate={props.canModerate}
                    collapsedIds={props.collapsedIds}
                    actions={props.actions}
                  />
                </li>
              </ul>
            </div>
          ))
        )}
      </div>
    ) : (
      <div
        ref={branchRef}
        id={branchId}
        class={cx(
          "forum-branch-flat relative mt-1.5",
          collapsed ? "h-6" : "flex flex-col gap-2.5",
        )}
      >
        {collapsed ? (
          <button
            type="button"
            data-forum-hidden-count="true"
            aria-expanded={false}
            aria-controls={branchId}
            aria-label={toggleLabel}
            title="Expand replies"
            onClick$={toggleCollapse}
            class={cx(
              "forum-hidden-count absolute top-0 left-px flex h-6 cursor-pointer items-center rounded-sm text-[11px] font-medium text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)]",
              focusRing,
            )}
          >
            {hiddenCount} {hiddenCount === 1 ? "reply" : "replies"} hidden
          </button>
        ) : (
          replies.map((reply) => (
            <div key={reply.id} class="forum-flat-reply relative min-w-0 max-w-full">
              <ul class="m-0 list-none p-0">
                <li class="min-w-0">
                  <CommentNode
                    comment={reply}
                    depth={props.depth + 1}
                    postId={props.postId}
                    viewerId={props.viewerId}
                    canModerate={props.canModerate}
                    collapsedIds={props.collapsedIds}
                    actions={props.actions}
                  />
                </li>
              </ul>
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
            class="pointer-events-none relative z-20 mt-px grid size-[22px] shrink-0 place-items-center rounded-full border border-dashed border-[var(--border-subtle)] text-[var(--text-tertiary)]"
          >
            <Icon name="trash-2" size={11} />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span class="text-[11.5px] leading-none font-semibold text-[var(--text-tertiary)]">
                [deleted]
              </span>
              <span class="font-mono text-[10px] leading-none tabular-nums text-[var(--text-tertiary)]">
                {props.comment.createdAtLabel}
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

  const canDelete =
    props.comment.authorId === props.viewerId || props.canModerate;

  return (
    <div
      data-comment-id={props.comment.id}
      class="forum-comment group/trunk relative min-w-0 max-w-full"
    >
      <div class="forum-comment-row relative flex min-w-0 items-start gap-2">
        <Avatar name={props.comment.authorName} size={22} class="pointer-events-none relative z-20 mt-px" />
        <div
          class="min-w-0 flex-1"
          style={
            props.comment.best
              ? {
                  backgroundColor:
                    "color-mix(in srgb, var(--accent-soft) 24%, var(--surface-1))",
                  borderRadius: "var(--radius-sm)",
                  padding: "4px 8px",
                }
              : undefined
          }
        >
          <div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span class="text-[12px] leading-tight font-semibold text-[var(--text-primary)]">
              {props.comment.authorName}
            </span>
            <span class="font-mono text-[10px] leading-tight tabular-nums text-[var(--text-tertiary)]">
              {props.comment.createdAtLabel}
            </span>
            {props.comment.pending ? (
              <span class="font-mono text-[9.5px] leading-none text-[var(--text-tertiary)]">
                sending…
              </span>
            ) : null}
            {props.comment.best ? (
              <span class="inline-flex items-center gap-1 text-[10.5px] leading-none font-semibold text-[var(--accent-text)]">
                <Icon name="check" size={11} strokeWidth={2.5} />
                Best answer
              </span>
            ) : null}
            {capped && hasReplies ? (
              <button
                type="button"
                onClick$={continueThread}
                title="Continue this thread in context"
                class={cx(
                  "inline-flex items-center gap-0.5 rounded-sm text-[10px] leading-none font-medium text-[var(--accent-text)] hover:underline",
                  focusRing,
                )}
              >
                Continue thread
                <Icon name="chevron-right" size={10} />
              </button>
            ) : null}
          </div>

          <div
            class={cx(
              "mt-0.5 min-w-0 break-words whitespace-pre-wrap text-[12.5px] leading-snug text-[var(--text-primary)]",
              props.comment.best ? "mt-1" : "mt-1.5",
            )}
          >
            <SafeMarkdown source={props.comment.bodyMarkdown} density="compact" />
          </div>

          <div class="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
            <VoteControl
              score={props.comment.score}
              vote={props.comment.myVote}
              label={`comment by ${props.comment.authorName}`}
              onVote$={(value) => {
                props.actions.onSetVote$(
                  "comment",
                  props.postId,
                  props.comment.id,
                  value,
                );
              }}
            />
            <ReactionBar
              reactions={props.comment.reactions}
              label={`comment by ${props.comment.authorName}`}
              onToggle$={(emoji) => {
                props.actions.onToggleReaction$(
                  "comment",
                  props.postId,
                  props.comment.id,
                  emoji,
                );
              }}
            />
            <button
              type="button"
              aria-expanded={replying.value}
              aria-controls={replying.value ? `${replyEditorId}-panel` : undefined}
              onClick$={() => {
                replying.value = !replying.value;
                replyError.value = "";
              }}
              class={cx(actionButton, replying.value && "text-[var(--accent-text)]")}
            >
              <Icon name="reply" size={13} />
              Reply
            </button>
            {canDelete ? (
              <button
                type="button"
                aria-label={`Delete comment by ${props.comment.authorName}`}
                title="Delete comment"
                onClick$={() => {
                  props.actions.onDeleteComment$(props.postId, props.comment.id);
                }}
                class={cx(
                  "grid size-8 place-items-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] sm:size-6",
                  focusRing,
                )}
              >
                <Icon name="trash-2" size={12} />
              </button>
            ) : null}
          </div>

          {replying.value ? (
            <div
              id={`${replyEditorId}-panel`}
              class="mt-2 min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)]"
            >
              <MarkdownEditor
                id={replyEditorId}
                value={replyText.value}
                onInput$={(value) => {
                  replyText.value = value;
                  if (replyError.value) replyError.value = "";
                }}
                label={`Reply to ${props.comment.authorName}`}
                placeholder={`Reply with Markdown…`}
                textareaClass="min-h-[72px]"
              />
              {replyError.value ? (
                <p
                  role="alert"
                  class="border-t border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-1.5 text-[11.5px] text-[var(--text-primary)]"
                >
                  {replyError.value}
                </p>
              ) : null}
              <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-2.5 py-1.5">
                <span class="text-[10.5px] text-[var(--text-tertiary)]">
                  Replying as you · Markdown supported
                </span>
                <div class="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    class="h-9 sm:h-8"
                    onClick$={() => {
                      replying.value = false;
                      replyError.value = "";
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    class="h-9 sm:h-8"
                    disabled={replyText.value.trim().length === 0}
                    onClick$={submitReply}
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

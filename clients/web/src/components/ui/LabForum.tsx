import { $, component$, useId, useOnDocument, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
import { SegmentedControl } from "./SegmentedControl";
import { cx, focusRing } from "./cx";
import { LabSection, Specimen } from "./LabShell";

type Vote = -1 | 0 | 1;
type SortMode = "top" | "new";

interface ForumReaction {
  emoji: string;
  count: number;
  mine: boolean;
}

interface ForumComment {
  id: string;
  author: string;
  time: string;
  body: string;
  score: number;
  order: number;
  best?: boolean;
  deleted?: boolean;
  reactions?: ForumReaction[];
  replies?: ForumComment[];
}

const REACTION_CHOICES = ["👍", "❤️", "😂", "🎉", "👀", "✅"] as const;

const POST = {
  title: "How should nested replies feel in a 390px channel?",
  author: "Mina Park",
  time: "2h ago",
  body: "We are prototyping a forum channel for longer threads: tags, reactions and replies that stay readable on a phone. Thoughts on indentation and where nesting should stop?",
  tags: ["design", "mobile", "forum"],
  score: 184,
  pinned: true,
  reactions: [
    { emoji: "👍", count: 24, mine: false },
    { emoji: "🎉", count: 6, mine: false },
    { emoji: "❤️", count: 4, mine: false },
  ] satisfies ForumReaction[],
};

const ROOTS: ForumComment[] = [
  {
    id: "c-mina",
    author: "Mina Park",
    time: "2h ago",
    body: "Cap visual indentation at three levels. Past that, replies stay flush under the parent with a quiet marker; the thread keeps its shape without squeezing text into a column.",
    score: 48,
    order: 1,
    best: true,
    reactions: [
      { emoji: "👍", count: 10, mine: false },
      { emoji: "❤️", count: 3, mine: false },
      { emoji: "🎉", count: 1, mine: false },
    ],
    replies: [
      {
        id: "c-jonas",
        author: "Jonas Weber",
        time: "1h ago",
        body: "Does the composer still tuck attachments behind the plus?",
        score: 21,
        order: 1,
        reactions: [
          { emoji: "👍", count: 5, mine: false },
          { emoji: "👀", count: 1, mine: false },
        ],
        replies: [
          {
            id: "c-mina-2",
            author: "Mina Park",
            time: "58m ago",
            body: "Yes. Attachments, emoji and mentions stay on the toolbar; everything else sits behind plus.",
            score: 14,
            order: 1,
            reactions: [{ emoji: "👍", count: 4, mine: false }],
            replies: [
              {
                id: "c-priya-deep",
                author: "Priya Nair",
                time: "41m ago",
                body: "Checked at 390 and 360, no overflow.",
                score: 6,
                order: 1,
                reactions: [{ emoji: "👍", count: 2, mine: false }],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "c-tomas",
    author: "Tomás Silva",
    time: "1h ago",
    body: "Should a pinned post sort above everything, or only inside the current filter?",
    score: 17,
    order: 2,
    reactions: [{ emoji: "👍", count: 4, mine: false }],
    replies: [
      {
        id: "c-priya",
        author: "Priya Nair",
        time: "39m ago",
        body: "Inside the current filter, with a quiet pin mark next to the title.",
        score: 11,
        order: 1,
        reactions: [{ emoji: "👍", count: 2, mine: false }],
      },
      {
        id: "c-deleted",
        author: "Deleted user",
        time: "48m ago",
        body: "",
        score: 0,
        order: 2,
        deleted: true,
        replies: [
          {
            id: "c-hana",
            author: "Hana Sato",
            time: "44m ago",
            body: "Inside the filter only. Pins should never jump the sort you picked.",
            score: 9,
            order: 1,
            reactions: [{ emoji: "👍", count: 3, mine: false }],
          },
        ],
      },
    ],
  },
  {
    id: "c-jonas-root",
    author: "Jonas Weber",
    time: "35m ago",
    body: "Small ask: let tags filter the feed straight from the post card.",
    score: 5,
    order: 3,
    reactions: [{ emoji: "👍", count: 1, mine: false }],
  },
];

const TOTAL_COMMENTS = 9;
const MAX_VISUAL_DEPTH = 3;

const TRUNK_LINE_ELBOW =
  "forum-trunk-line pointer-events-none absolute top-0 w-px overflow-visible text-[color-mix(in_srgb,var(--border-strong)_55%,transparent)] transition-[color,stroke-width] duration-150 " + " " +
  [
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-branch>.forum-reply>.forum-trunk-elbow>&]:text-[var(--accent-border)]',
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-branch>.forum-reply>.forum-trunk-elbow>&]:[stroke-width:1.5px]',
  ].join(" ");
const TRUNK_LINE_STEM =
  "forum-trunk-line pointer-events-none absolute top-0 w-px overflow-visible text-[color-mix(in_srgb,var(--border-strong)_55%,transparent)] transition-[color,stroke-width] duration-150 " + " " +
  [
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-comment-row>.forum-trunk-stem>&]:text-[var(--accent-border)]',
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-comment-row>.forum-trunk-stem>&]:[stroke-width:1.5px]',
  ].join(" ");
const TRUNK_LINE_FLATSTEM =
  "forum-trunk-line pointer-events-none absolute top-0 w-px overflow-visible text-[color-mix(in_srgb,var(--border-strong)_55%,transparent)] transition-[color,stroke-width] duration-150 " + " " +
  [
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-comment-row>.forum-trunk-flat>&]:text-[var(--accent-border)]',
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-comment-row>.forum-trunk-flat>&]:[stroke-width:1.5px]',
  ].join(" ");
const FLAT_SIBLING_LINE =
  "forum-flat-line pointer-events-none absolute top-[22px] bottom-[-10px] left-[10.5px] w-px bg-[color-mix(in_srgb,var(--border-strong)_55%,transparent)] transition-[background-color,width,left] duration-150 " +
  [
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-branch-flat>.forum-flat-reply>&]:bg-[var(--accent-border)]',
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-branch-flat>.forum-flat-reply>&]:left-[10.25px]',
    '[.forum-comment:has(>.forum-comment-row>.forum-trunk-stem:hover,>.forum-comment-row>.forum-trunk-stem:focus-visible,>.forum-branch>.forum-reply>.forum-trunk-elbow:hover,>.forum-branch>.forum-hidden-count:hover,>.forum-branch>.forum-hidden-count:focus-visible,>.forum-comment-row>.forum-trunk-flat:hover,>.forum-comment-row>.forum-trunk-flat:focus-visible,>.forum-branch-flat>.forum-hidden-count:hover,>.forum-branch-flat>.forum-hidden-count:focus-visible)>.forum-branch-flat>.forum-flat-reply>&]:w-[1.5px]',
  ].join(" ");

const SORT_OPTIONS = [
  { value: "top", label: "Top" },
  { value: "new", label: "New" },
];

const POST_TAGS = ["question", "showcase", "bug", "idea"] as const;
type PostTag = (typeof POST_TAGS)[number];

const CANVAS = "min-w-0 max-w-full rounded-[var(--radius-2xl)] bg-[var(--surface-0)] p-2.5 sm:p-3";

const actionButton = `inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] ${focusRing}`;

function countReplies(list: ForumComment[]): number {
  return list.reduce(
    (sum, reply) => sum + 1 + countReplies(reply.replies ?? []),
    0,
  );
}

/** Reddit/YouTube-style outlined vote control: up arrow, score, down arrow. */
const VoteControl = component$<{
  score: number;
  label: string;
  onVote$?: QRL<(score: number) => void>;
}>((props) => {
  const vote = useSignal<Vote>(0);
  const shown = props.score + vote.value;

  const toggle = $((direction: Exclude<Vote, 0>) => {
    vote.value = vote.value === direction ? 0 : direction;
    props.onVote$?.(props.score + vote.value);
  });

  return (
    <span
      role="group"
      aria-label={`Vote on ${props.label}`}
      class="inline-flex shrink-0 items-center gap-0.5"
    >
      <button
        type="button"
        aria-label={`Upvote ${props.label}`}
        aria-pressed={vote.value === 1}
        onClick$={() => toggle(1)}
        class={cx(
          "grid size-6 place-items-center rounded-full transition-colors duration-150",
          focusRing,
          vote.value === 1
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)]",
        )}
      >
        <Icon name="arrow-up" size={14} strokeWidth={2.25} />
      </button>
      <span
        class="min-w-4 text-center font-mono text-[10.5px] leading-none font-semibold tabular-nums text-[var(--text-secondary)]"
        aria-live="polite"
      >
        {shown}
      </span>
      <button
        type="button"
        aria-label={`Downvote ${props.label}`}
        aria-pressed={vote.value === -1}
        onClick$={() => toggle(-1)}
        class={cx(
          "grid size-6 place-items-center rounded-full transition-colors duration-150",
          focusRing,
          vote.value === -1
            ? "bg-[var(--danger-soft)] text-[var(--danger)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--danger)]",
        )}
      >
        <Icon name="arrow-down" size={14} strokeWidth={2.25} />
      </button>
    </span>
  );
});

/** Slack-style emoji reactions: active chips toggle, plus opens a small picker. */
const ReactionBar = component$<{
  initial: ForumReaction[];
  label: string;
  onReact$?: QRL<(emoji: string, active: boolean) => void>;
}>((props) => {
  const reactions = useSignal<ForumReaction[]>(
    props.initial.map((reaction) => ({ ...reaction })),
  );
  const pickerOpen = useSignal(false);

  useOnDocument(
    "keydown",
    $((event) => {
      if (pickerOpen.value && (event as KeyboardEvent).key === "Escape") {
        pickerOpen.value = false;
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      if (!pickerOpen.value) return;
      const target = event.target as Element | null;
      if (!target?.closest("[data-forum-reaction-picker],[data-forum-reaction-toggle]")) {
        pickerOpen.value = false;
      }
    }),
  );

  const toggle = $((emoji: string) => {
    const existing = reactions.value.find((reaction) => reaction.emoji === emoji);
    if (existing) {
      const active = !existing.mine;
      const nextCount = Math.max(0, existing.count + (active ? 1 : -1));
      reactions.value = reactions.value
        .map((reaction) =>
          reaction.emoji === emoji
            ? { ...reaction, mine: nextCount > 0 && active, count: nextCount }
            : reaction,
        )
        .filter((reaction) => reaction.count > 0);
      props.onReact$?.(emoji, active);
      return;
    }
    reactions.value = [...reactions.value, { emoji, count: 1, mine: true }];
    pickerOpen.value = false;
    props.onReact$?.(emoji, true);
  });

  return (
    <span
      role="group"
      aria-label={`Reactions on ${props.label}`}
      class="inline-flex min-w-0 flex-wrap items-center gap-1"
    >
      {reactions.value.map((reaction) => (
        <button
          key={reaction.emoji}
          type="button"
          aria-pressed={reaction.mine}
          aria-label={`${reaction.emoji} ${reaction.count} ${reaction.count === 1 ? "reaction" : "reactions"}, ${reaction.mine ? "including yours" : "click to add yours"}`}
          onClick$={() => toggle(reaction.emoji)}
          class={cx(
            "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] leading-none transition-colors duration-150",
            focusRing,
            reaction.mine
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
          )}
        >
          <span aria-hidden="true" class="text-[12px] leading-none">{reaction.emoji}</span>
          <span class="font-mono text-[10.5px] font-medium tabular-nums">{reaction.count}</span>
        </button>
      ))}
      <span class="relative inline-flex">
        <button
          type="button"
          aria-label={`Add reaction to ${props.label}`}
          aria-expanded={pickerOpen.value}
          title="Add reaction"
          data-forum-reaction-toggle
          onClick$={() => {
            pickerOpen.value = !pickerOpen.value;
          }}
          class={cx(
            "grid size-6 place-items-center rounded-full border border-dashed border-[var(--border-strong)] text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
            focusRing,
          )}
        >
          <Icon name="smile" size={13} />
        </button>
        {pickerOpen.value ? (
          <span
            role="group"
            aria-label="Pick a reaction"
            data-forum-reaction-picker
            class="ui-pop-in absolute right-0 bottom-[calc(100%+6px)] z-30 flex w-max flex-nowrap items-center gap-0.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-2)]"
          >
            {REACTION_CHOICES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`Add ${emoji} reaction`}
                onClick$={() => toggle(emoji)}
                class={cx(
                  "grid size-7 place-items-center rounded-full text-[14px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)]",
                  focusRing,
                )}
              >
                <span aria-hidden="true">{emoji}</span>
              </button>
            ))}
          </span>
        ) : null}
      </span>
    </span>
  );
});

/** Forum post card: horizontal vote + reactions in the footer, pinned badge, tags and comments. */
const PostCard = component$<{
  comments: number;
  onEvent$?: QRL<(message: string) => void>;
}>((props) => (
  <article class="min-w-0 max-w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 sm:p-4">
    <div class="flex min-w-0 items-start gap-2">
      <Avatar name={POST.author} size={24} class="mt-px" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="text-[12px] leading-none font-semibold text-[var(--text-primary)]">
            {POST.author}
          </span>
          <span class="font-mono text-[10px] leading-none tabular-nums text-[var(--text-tertiary)]">
            {POST.time}
          </span>
          {POST.pinned ? (
            <span class="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] leading-none font-semibold text-[var(--accent-text)]">
              <Icon name="pin" size={10} />
              Pinned
            </span>
          ) : null}
        </div>
        <h3 class="mt-1.5 font-display text-[20px] leading-[1.05] font-extrabold tracking-[-0.035em] break-words text-[var(--text-primary)] sm:text-[23px]">
          {POST.title}
        </h3>
        <p class="mt-1.5 text-[13px] leading-relaxed break-words text-[var(--text-secondary)]">
          {POST.body}
        </p>
        <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
          {POST.tags.map((tag) => (
            <span
              key={tag}
              class="inline-flex h-6 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2.5 font-mono text-[10px] text-[var(--text-secondary)]"
            >
              #{tag}
            </span>
          ))}
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-[var(--border-subtle)] pt-2.5">
          <VoteControl
            score={POST.score}
            label="this post"
            onVote$={(score) => props.onEvent$?.(`post vote, score ${score}`)}
          />
          <ReactionBar
            initial={POST.reactions}
            label="this post"
            onReact$={(emoji, active) =>
              props.onEvent$?.(`post reaction ${emoji} ${active ? "added" : "removed"}`)
            }
          />
          <span class="inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium text-[var(--text-secondary)]">
            <Icon name="message-square" size={13} />
            {props.comments} {props.comments === 1 ? "comment" : "comments"}
          </span>
          <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)] max-sm:basis-full max-sm:pl-0.5">
            Last reply 35m ago
          </span>
          <span class="ml-auto inline-flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Share post"
              title="Share post"
              onClick$={() => props.onEvent$?.("post share opened")}
              class={cx(
                "grid size-6 place-items-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="share" size={13} />
            </button>
            <button
              type="button"
              aria-label="More post actions"
              title="More actions"
              class={cx(
                "grid size-6 place-items-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="more-horizontal" size={14} />
            </button>
          </span>
        </div>
      </div>
    </div>
  </article>
));

/** Reddit-style recursive comment: avatar header, inline best-answer highlight, vote/reaction action row, and clickable curved elbow connectors that collapse/expand the branch. */
const CommentNode = component$<{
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
          replies.map((reply, index) => {
            const last = index === replies.length - 1;
            return (
              <div key={reply.id} class="forum-reply relative min-w-0 max-w-full">
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  data-forum-trunk-control="true"
                  title="Collapse replies"
                  onClick$={toggleCollapse}
                  class={cx(
                    "forum-trunk-elbow group absolute -left-[26.5px] top-0 z-10 w-6 cursor-pointer rounded-sm",
                    last ? "h-full" : "h-[calc(100%+8px)]",
                  )}
                >
                  <svg
                    aria-hidden="true"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1"
                    class={cx(TRUNK_LINE_ELBOW, "left-[11px] h-full")}
                  >
                    <line x1="0.5" y1="0" x2="0.5" y2={last ? "4.5" : "100%"} />
                    <path d="M0.5 4.5 Q0.5 12 8 12 H15.5" />
                  </svg>
                </button>
                <CommentNode
                  comment={reply}
                  depth={props.depth + 1}
                  onReply$={props.onReply$}
                  onEvent$={props.onEvent$}
                />
              </div>
            );
          })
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
          replies.map((reply, index) => (
            <div key={reply.id} class="forum-flat-reply relative min-w-0 max-w-full">
              {index < replies.length - 1 ? (
                <span aria-hidden="true" class={FLAT_SIBLING_LINE} />
              ) : null}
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
        class="forum-comment relative min-w-0 max-w-full"
      >
        <div class="forum-comment-row relative flex min-w-0 items-start gap-2">
          {hasReplies && indentsChildren ? (
            <button
              type="button"
              data-forum-trunk-control="true"
              aria-expanded={!collapsed.value}
              aria-controls={branchId}
              aria-label={toggleLabel}
              title={collapsed.value ? "Expand replies" : "Collapse replies"}
              onClick$={toggleCollapse}
              class={cx(
                "forum-trunk-stem group absolute left-[11.5px] top-[23px] z-10 h-[calc(100%-17px)] w-6 -translate-x-1/2 cursor-pointer rounded-sm",
                focusRing,
              )}
            >
              <svg
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                stroke-width="1"
                class={cx(
                  TRUNK_LINE_STEM,
                  "left-[calc(50%-0.5px)] -translate-x-1/2",
                  collapsed.value ? "h-[calc(100%+18px)]" : "h-full",
                )}
              >
                <line x1="0.5" y1="0" x2="0.5" y2="100%" />
              </svg>
            </button>
          ) : null}
          {hasReplies && !indentsChildren ? (
            <button
              type="button"
              data-forum-trunk-control="true"
              aria-expanded={!collapsed.value}
              aria-controls={branchId}
              aria-label={toggleLabel}
              title={collapsed.value ? "Expand replies" : "Collapse replies"}
              onClick$={toggleCollapse}
              class={cx(
                "forum-trunk-flat group absolute left-[11.5px] top-[23px] w-6 -translate-x-1/2 cursor-pointer rounded-sm",
                collapsed.value ? "bottom-[-24px]" : "bottom-[-8px]",
                focusRing,
              )}
            >
              <svg
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                stroke-width="1"
                class={cx(TRUNK_LINE_FLATSTEM, "left-[calc(50%-0.5px)] h-full -translate-x-1/2")}
              >
                <line x1="0.5" y1="0" x2="0.5" y2="100%" />
              </svg>
            </button>
          ) : null}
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
        {branch}
      </div>
    );
  }

  return (
    <div
      data-comment-id={props.comment.id}
      class="forum-comment relative min-w-0 max-w-full"
    >
      <div class="forum-comment-row relative flex min-w-0 items-start gap-2">
        {hasReplies && indentsChildren ? (
          <button
            type="button"
            data-forum-trunk-control="true"
            aria-expanded={!collapsed.value}
            aria-controls={branchId}
            aria-label={toggleLabel}
            title={collapsed.value ? "Expand replies" : "Collapse replies"}
            onClick$={toggleCollapse}
            class={cx(
              "forum-trunk-stem group absolute left-[11.5px] top-[23px] z-10 h-[calc(100%-17px)] w-6 -translate-x-1/2 cursor-pointer rounded-sm",
              focusRing,
            )}
          >
            <svg
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1"
              class={cx(
                TRUNK_LINE_STEM,
                "left-[calc(50%-0.5px)] -translate-x-1/2",
                collapsed.value ? "h-[calc(100%+18px)]" : "h-full",
              )}
            >
              <line x1="0.5" y1="0" x2="0.5" y2="100%" />
            </svg>
          </button>
        ) : null}
        {hasReplies && !indentsChildren ? (
          <button
            type="button"
            data-forum-trunk-control="true"
            aria-expanded={!collapsed.value}
            aria-controls={branchId}
            aria-label={toggleLabel}
            title={collapsed.value ? "Expand replies" : "Collapse replies"}
            onClick$={toggleCollapse}
            class={cx(
              "forum-trunk-flat group absolute left-[11.5px] top-[23px] w-6 -translate-x-1/2 cursor-pointer rounded-sm",
              collapsed.value ? "bottom-[-24px]" : "bottom-[-8px]",
              focusRing,
            )}
          >
            <svg
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1"
              class={cx(TRUNK_LINE_FLATSTEM, "left-[calc(50%-0.5px)] h-full -translate-x-1/2")}
            >
              <line x1="0.5" y1="0" x2="0.5" y2="100%" />
            </svg>
          </button>
        ) : null}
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
      {branch}
    </div>
  );
});

/** Sorted top-level comment list. */
const CommentTree = component$<{
  totalComments: number;
  onReply$: QRL<() => void>;
  onEvent$?: QRL<(message: string) => void>;
}>((props) => {
  const sort = useSignal<SortMode>("top");
  const ordered =
    sort.value === "top"
      ? [...ROOTS].sort((a, b) => a.order - b.order)
      : [...ROOTS].sort((a, b) => b.order - a.order);

  return (
    <div
      data-sort={sort.value}
      class="min-w-0 max-w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2.5 sm:p-3"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[12px] font-semibold text-[var(--text-primary)]">
            {props.totalComments} comments
          </span>
          <span class="text-[10.5px] text-[var(--text-tertiary)]">
            {sort.value === "top" ? "Curated order" : "Newest first"}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-[10.5px] font-medium text-[var(--text-tertiary)]">
            Sort
          </span>
          <SegmentedControl
            options={SORT_OPTIONS}
            value={sort.value}
            onChange$={(value) => {
              sort.value = value === "new" ? "new" : "top";
            }}
            size="sm"
            aria-label="Sort comments"
            class="max-sm:[&>button]:h-9 max-sm:[&>button]:px-3"
          />
        </div>
      </div>
      <div class="mt-2.5 flex min-w-0 flex-col gap-2.5">
        {ordered.map((comment) => (
          <CommentNode
            key={comment.id}
            comment={comment}
            depth={0}
            onReply$={props.onReply$}
            onEvent$={props.onEvent$}
          />
        ))}
      </div>
    </div>
  );
});

/** Compact new-post composer with title, body, one tag and a guarded Post button. */
const NewPostComposer = component$<{
  onPosted$: QRL<(title: string) => void>;
}>((props) => {
  const title = useSignal("");
  const body = useSignal("");
  const tag = useSignal<PostTag>("question");
  const canPost = title.value.trim().length > 0;

  const submit = $(() => {
    const clean = title.value.trim();
    if (!clean) return;
    props.onPosted$(clean);
    title.value = "";
    body.value = "";
  });

  return (
    <div class={CANVAS}>
      <div class="rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[color:var(--focus-ring)]">
        <div class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
          <span class="text-[11.5px] font-semibold text-[var(--accent-text)]">
            New post
          </span>
          <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
            #design-review
          </span>
        </div>
        <input
          type="text"
          value={title.value}
          maxLength={120}
          placeholder="Post title"
          aria-label="Post title"
          onInput$={(event) => {
            title.value = (event.target as HTMLInputElement).value;
          }}
          class="block w-full bg-transparent px-3.5 pt-2.5 pb-0.5 font-display text-[17px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
        />
        <textarea
          rows={2}
          maxLength={600}
          value={body.value}
          placeholder="Add details, context or a question…"
          aria-label="Post body"
          onInput$={(event) => {
            body.value = (event.target as HTMLTextAreaElement).value;
          }}
          class="block w-full resize-none bg-transparent px-3.5 pt-1 pb-2 text-[12.5px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
        />
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2">
          <div
            class="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Post tag"
          >
            {POST_TAGS.map((item) => {
              const selected = tag.value === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={selected}
                  onClick$={() => {
                    tag.value = item;
                  }}
                  class={cx(
                    "inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors duration-150 max-sm:h-9 max-sm:px-3",
                    focusRing,
                    selected
                      ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                  )}
                >
                  #{item}
                </button>
              );
            })}
          </div>
          <Button size="sm" disabled={!canPost} onClick$={() => submit()}>
            <Icon name="send" size={14} />
            Post
          </Button>
        </div>
      </div>
      <p
        class="mt-2 px-1 text-[11px] text-[var(--text-tertiary)]"
        aria-live="polite"
      >
        {canPost
          ? `Ready to post #${tag.value} in #design-review`
          : "Add a title to enable posting"}
      </p>
    </div>
  );
});

/** 06 — Forum channel: post card, nested comment tree and compact composer. */
export const LabForum = component$(() => {
  const extraComments = useSignal(0);
  const lastAction = useSignal("");

  const handleReply = $(() => {
    extraComments.value += 1;
    lastAction.value = "reply posted";
  });

  const handlePost = $((title: string) => {
    lastAction.value = `post created, ${title}`;
  });

  return (
    <LabSection
      id="forum"
      index="06"
      title="Forum"
      intro="Forum channels slow the conversation down: one post carries the question, votes and reactions sit under each post and comment, and threaded replies stay readable without squeezing text into a narrow column."
    >
      <Specimen
        label="forum.post_card"
        caption="Post card with pinned badge, author, tags and a horizontal footer: vote arrows, reaction chips with an add-reaction picker, comment count and share."
      >
        <div class={CANVAS}>
          <PostCard
            comments={TOTAL_COMMENTS + extraComments.value}
            onEvent$={(message) => {
              lastAction.value = message;
            }}
          />
        </div>
      </Specimen>

      <Specimen
        label="forum.comment_tree"
        caption="Three visual nesting levels with curved connector elbows and collapse circles on the rail. Votes and reactions sit in each compact action row, Reply opens an inline field, and removed comments leave a tombstone with replies intact."
      >
        <div class={CANVAS}>
          <CommentTree
            totalComments={TOTAL_COMMENTS + extraComments.value}
            onReply$={handleReply}
            onEvent$={(message) => {
              lastAction.value = message;
            }}
          />
        </div>
      </Specimen>

      <Specimen
        label="forum.composer"
        caption="Compact new-post composer: title, optional body and one tag. Post stays disabled until the title has text."
      >
        <NewPostComposer onPosted$={handlePost} />
      </Specimen>

      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-3 sm:gap-x-4 sm:px-6 sm:py-3.5 md:px-8">
        <p class="text-[11.5px] text-[var(--text-tertiary)]">
          Vote, react, collapse a branch or open Reply.
        </p>
        <p
          class="font-mono text-[10.5px] text-[var(--text-secondary)]"
          aria-live="polite"
        >
          {lastAction.value ? `Event: ${lastAction.value}` : "No event yet"}
        </p>
      </div>
    </LabSection>
  );
});

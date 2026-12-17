import { $, component$, useId, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { SegmentedControl } from "./SegmentedControl";
import { cx, focusRing } from "./cx";
import { LabSection, Specimen } from "./LabShell";

type Vote = -1 | 0 | 1;
type SortMode = "top" | "new";

interface ForumComment {
  id: string;
  author: string;
  time: string;
  body: string;
  score: number;
  order: number;
  best?: boolean;
  deleted?: boolean;
  replies?: ForumComment[];
}

const POST = {
  title: "How should nested replies feel in a 390px channel?",
  author: "Mina Park",
  time: "2h ago",
  body: "We are prototyping a forum channel for longer threads: a vote rail, tags, and replies that stay readable on a phone. Thoughts on indentation and where nesting should stop?",
  tags: ["design", "mobile", "forum"],
  score: 184,
  pinned: true,
};

const ROOTS: ForumComment[] = [
  {
    id: "c-mina",
    author: "Mina Park",
    time: "2h ago",
    body: "Cap visual indentation at three levels. Past that, replies stay flush under the parent with a quiet marker — the thread keeps its shape without squeezing text into a column.",
    score: 48,
    order: 1,
    best: true,
    replies: [
      {
        id: "c-jonas",
        author: "Jonas Weber",
        time: "1h ago",
        body: "Does the composer still tuck attachments behind the plus?",
        score: 21,
        order: 1,
        replies: [
          {
            id: "c-mina-2",
            author: "Mina Park",
            time: "58m ago",
            body: "Yes. Attachments, emoji and mentions stay on the toolbar; everything else sits behind plus.",
            score: 14,
            order: 1,
            replies: [
              {
                id: "c-priya-deep",
                author: "Priya Nair",
                time: "41m ago",
                body: "Checked at 390 and 360 — no overflow.",
                score: 6,
                order: 1,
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
    replies: [
      {
        id: "c-deleted",
        author: "Deleted user",
        time: "48m ago",
        body: "",
        score: 0,
        order: 1,
        deleted: true,
        replies: [
          {
            id: "c-hana",
            author: "Hana Sato",
            time: "44m ago",
            body: "Inside the filter only — pins should never jump the sort you picked.",
            score: 9,
            order: 1,
          },
        ],
      },
      {
        id: "c-priya",
        author: "Priya Nair",
        time: "39m ago",
        body: "Inside the current filter, with a quiet pin mark next to the title.",
        score: 11,
        order: 2,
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
  },
];

/** Total comments in the static specimen tree. */
const TOTAL_COMMENTS = 9;
/** Visual nesting levels before indentation stops. */
const MAX_VISUAL_DEPTH = 3;

const SORT_OPTIONS = [
  { value: "top", label: "Top" },
  { value: "new", label: "New" },
];

const POST_TAGS = ["question", "showcase", "bug", "idea"] as const;
type PostTag = (typeof POST_TAGS)[number];

const CANVAS = "rounded-[var(--radius-lg)] bg-[var(--surface-0)] p-3 sm:p-5";

const voteButton =
  "inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150 max-sm:h-9 max-sm:w-9";

const actionButton =
  "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 font-mono text-[10.5px] font-medium text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] max-sm:h-10 max-sm:px-3";

function countReplies(replies: ForumComment[] | undefined): number {
  if (!replies || replies.length === 0) return 0;
  return replies.reduce(
    (sum, reply) => sum + 1 + countReplies(reply.replies),
    0,
  );
}

/** Up / score / down rail with aria-pressed toggles. */
const VoteRail = component$<{ base: number; label: string }>((props) => {
  const vote = useSignal<Vote>(0);
  const score = props.base + vote.value;
  return (
    <div class="flex shrink-0 flex-col items-center gap-0.5">
      <button
        type="button"
        aria-label={`Upvote ${props.label}`}
        aria-pressed={vote.value === 1}
        onClick$={() => {
          vote.value = vote.value === 1 ? 0 : 1;
        }}
        class={cx(
          voteButton,
          focusRing,
          vote.value === 1
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)]",
        )}
      >
        <Icon
          name="arrow-down"
          size={15}
          strokeWidth={2.25}
          class="rotate-180"
        />
      </button>
      <span
        aria-live="polite"
        class={cx(
          "font-mono text-[12px] leading-none font-semibold tabular-nums",
          vote.value === 1
            ? "text-[var(--accent-text)]"
            : vote.value === -1
              ? "text-[var(--danger)]"
              : "text-[var(--text-primary)]",
        )}
      >
        {score}
      </span>
      <button
        type="button"
        aria-label={`Downvote ${props.label}`}
        aria-pressed={vote.value === -1}
        onClick$={() => {
          vote.value = vote.value === -1 ? 0 : -1;
        }}
        class={cx(
          voteButton,
          focusRing,
          vote.value === -1
            ? "bg-[var(--danger-soft)] text-[var(--danger)]"
            : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--danger)]",
        )}
      >
        <Icon name="arrow-down" size={15} strokeWidth={2.25} />
      </button>
    </div>
  );
});

/** Forum post card: vote rail, pinned badge, author, title, body, tags, comment count. */
const PostCard = component$<{ comments: number }>((props) => (
  <article class="flex min-w-0 gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 shadow-[var(--shadow-1)] sm:gap-4 sm:p-5">
    <VoteRail base={POST.score} label="post" />
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {POST.pinned ? (
          <Badge tone="accent" class="gap-1">
            <Icon name="pin" size={11} />
            Pinned
          </Badge>
        ) : null}
        <Avatar name={POST.author} size="sm" />
        <span class="text-[12px] font-semibold text-[var(--text-primary)]">
          {POST.author}
        </span>
        <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
          {POST.time}
        </span>
      </div>
      <h3 class="mt-2.5 font-display text-[20px] leading-[1.05] font-extrabold tracking-[-0.035em] break-words text-[var(--text-primary)] sm:text-[24px]">
        {POST.title}
      </h3>
      <p class="mt-2 text-[13px] leading-relaxed break-words text-[var(--text-secondary)]">
        {POST.body}
      </p>
      <div class="mt-3.5 flex flex-wrap items-center gap-1.5">
        {POST.tags.map((tag) => (
          <span
            key={tag}
            class="inline-flex h-6 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2 font-mono text-[10.5px] text-[var(--text-secondary)]"
          >
            #{tag}
          </span>
        ))}
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[var(--border-subtle)] pt-3">
        <span class="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
          <Icon name="message-square" size={14} />
          {props.comments} comments
        </span>
        <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
          last reply · 35m ago
        </span>
      </div>
    </div>
  </article>
));

/** Recursive comment node: vote rail, best-answer highlight, collapse, inline reply, tombstone. */
const CommentNode = component$<{
  comment: ForumComment;
  depth: number;
  onReply$: QRL<() => void>;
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
  const indentsChildren = props.depth < MAX_VISUAL_DEPTH - 1;
  const capped = props.depth >= MAX_VISUAL_DEPTH;

  const branch =
    hasReplies && !collapsed.value ? (
      <div
        id={branchId}
        class={cx(
          "mt-2.5 flex flex-col gap-3",
          indentsChildren &&
            "border-l-2 border-[var(--border-subtle)] pl-2 sm:pl-4",
        )}
      >
        {replies.map((reply) => (
          <CommentNode
            key={reply.id}
            comment={reply}
            depth={props.depth + 1}
            onReply$={props.onReply$}
          />
        ))}
      </div>
    ) : null;

  if (props.comment.deleted) {
    return (
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--border-subtle)] text-[var(--text-tertiary)]">
            <Icon name="trash-2" size={12} />
          </span>
          <span class="font-mono text-[10.5px] tracking-[0.06em] text-[var(--text-tertiary)] uppercase">
            Comment removed
          </span>
          <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
            {props.comment.time}
          </span>
        </div>
        <p class="mt-1.5 rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-tertiary)]">
          This comment was deleted by its author. Replies stay in place.
        </p>
        {branch}
      </div>
    );
  }

  return (
    <div class="flex min-w-0 gap-1.5 sm:gap-3">
      <VoteRail
        base={props.comment.score}
        label={`comment by ${props.comment.author}`}
      />
      <div class="min-w-0 flex-1">
        <div
          class={cx(
            "min-w-0",
            props.comment.best &&
              "rounded-[var(--radius-md)] border border-[var(--accent-border)] bg-[var(--surface-1)] p-2.5 shadow-[var(--shadow-1)] sm:p-3",
          )}
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Avatar name={props.comment.author} size="sm" />
            <span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
              {props.comment.author}
            </span>
            <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
              {props.comment.time}
            </span>
            {props.comment.best ? (
              <Badge tone="success" dot class="h-[18px] px-1.5 text-[10px]">
                Best answer
              </Badge>
            ) : null}
            {capped ? (
              <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
                ↳ depth cap · {MAX_VISUAL_DEPTH}
              </span>
            ) : null}
          </div>
          <p class="mt-1 text-[13px] leading-relaxed break-words text-[var(--text-secondary)]">
            {props.comment.body}
          </p>
          <div class="mt-1.5 flex flex-wrap items-center gap-1">
            {hasReplies ? (
              <button
                type="button"
                aria-expanded={!collapsed.value}
                aria-controls={branchId}
                onClick$={() => {
                  collapsed.value = !collapsed.value;
                }}
                class={cx(
                  actionButton,
                  focusRing,
                  collapsed.value && "text-[var(--accent-text)]",
                )}
              >
                <Icon
                  name="chevron-down"
                  size={14}
                  class={cx(
                    "transition-transform duration-150",
                    collapsed.value && "-rotate-90",
                  )}
                />
                {collapsed.value
                  ? `Expand · ${hiddenCount} ${hiddenCount === 1 ? "reply" : "replies"}`
                  : "Collapse thread"}
              </button>
            ) : null}
            <button
              type="button"
              aria-expanded={replying.value}
              onClick$={() => {
                replying.value = !replying.value;
              }}
              class={cx(
                actionButton,
                focusRing,
                replying.value && "text-[var(--accent-text)]",
              )}
            >
              <Icon name="reply" size={13} />
              Reply
            </button>
          </div>

          {replying.value ? (
            <div class="ui-toast mt-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--shadow-1)] focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[color:var(--focus-ring)]">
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
                class="block w-full resize-none bg-transparent px-1.5 pt-1 text-[13px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
              />
              <div class="mt-1 flex flex-wrap items-center justify-between gap-2">
                <span class="px-1.5 font-mono text-[10px] text-[var(--text-tertiary)]">
                  Enter sends · Shift+Enter new line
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
        {branch}
      </div>
    </div>
  );
});

/** Sorted top-level comment list. */
const CommentTree = component$<{
  totalComments: number;
  onReply$: QRL<() => void>;
}>((props) => {
  const sort = useSignal<SortMode>("top");
  const ordered =
    sort.value === "top"
      ? [...ROOTS].sort((a, b) => b.score - a.score)
      : [...ROOTS].sort((a, b) => b.order - a.order);

  return (
    <div
      data-sort={sort.value}
      class="min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 shadow-[var(--shadow-1)] sm:p-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
            {props.totalComments} comments
          </span>
          <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
            {sort.value === "top" ? "highest score first" : "newest first"}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] tracking-[0.06em] text-[var(--text-tertiary)] uppercase">
            Sort
          </span>
          <SegmentedControl
            options={SORT_OPTIONS}
            value={sort.value}
            onChange$={(value) => {
              sort.value = value === "new" ? "new" : "top";
            }}
            size="md"
            aria-label="Sort comments"
            class="max-sm:[&>button]:h-10 max-sm:[&>button]:px-4"
          />
        </div>
      </div>
      <div class="mt-3.5 flex flex-col gap-4 sm:mt-4 sm:gap-5">
        {ordered.map((comment) => (
          <CommentNode
            key={comment.id}
            comment={comment}
            depth={0}
            onReply$={props.onReply$}
          />
        ))}
      </div>
    </div>
  );
});

/** Compact new-post composer with title, body, one tag and a guarded Post button. */
const NewPostComposer = component$<{ onPosted$: QRL<(title: string) => void> }>(
  (props) => {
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
        <div class="rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-1)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[color:var(--focus-ring)]">
          <div class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
            <span class="inline-flex h-6 items-center rounded-full bg-[var(--accent-soft)] px-2 font-mono text-[10px] font-semibold tracking-[0.06em] text-[var(--accent-text)] uppercase">
              New post
            </span>
            <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
              #design-review · forum channel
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
            class="block w-full bg-transparent px-3.5 pt-3 pb-1 font-display text-[17px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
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
            class="block w-full resize-none bg-transparent px-3.5 pt-1.5 pb-2 text-[13px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
          />
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2.5">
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
                      "inline-flex h-7 items-center rounded-full border px-2.5 font-mono text-[10.5px] transition-colors duration-150 max-sm:h-9 max-sm:px-3",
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
            <Button size="md" disabled={!canPost} onClick$={() => submit()}>
              <Icon name="send" size={14} />
              Post
            </Button>
          </div>
        </div>
        <p
          class="mt-2 px-1 font-mono text-[10.5px] text-[var(--text-tertiary)]"
          aria-live="polite"
        >
          {canPost
            ? `ready · #${tag.value} · posts to #design-review`
            : "add a title to enable posting"}
        </p>
      </div>
    );
  },
);

/** 06 — Forum channel: post card, nested comment tree and compact composer. */
export const LabForum = component$(() => {
  const extraComments = useSignal(0);
  const lastAction = useSignal("");

  const handleReply = $(() => {
    extraComments.value += 1;
    lastAction.value = "reply posted";
  });

  const handlePost = $((title: string) => {
    lastAction.value = `post created · ${title}`;
  });

  return (
    <LabSection
      id="forum"
      index="06"
      title="Forum"
      intro="Forum channels slow the conversation down: one post carries the question, votes sort what matters, and nested replies keep side threads readable without squeezing text into a narrow column."
    >
      <Specimen
        label="forum.post_card"
        caption="Vote rail, pinned badge, author, tags and comment count. Click the arrows to toggle a vote; the score follows."
      >
        <div class={CANVAS}>
          <PostCard comments={TOTAL_COMMENTS + extraComments.value} />
        </div>
      </Specimen>

      <Specimen
        label="forum.comment_tree"
        caption="Three visual nesting levels; deeper replies stay flush under their parent with a quiet cap marker. Collapse hides a branch and keeps the hidden count, Reply opens an inline field, and removed comments leave a tombstone with replies intact."
      >
        <div class={CANVAS}>
          <CommentTree
            totalComments={TOTAL_COMMENTS + extraComments.value}
            onReply$={handleReply}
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
        <p class="font-mono text-[11px] text-[var(--text-tertiary)]">
          Vote on a post or comment · collapse a branch · open Reply
        </p>
        <p
          class="font-mono text-[11px] text-[var(--text-secondary)]"
          aria-live="polite"
        >
          {lastAction.value
            ? `event · ${lastAction.value}`
            : "event · none yet"}
        </p>
      </div>
    </LabSection>
  );
});

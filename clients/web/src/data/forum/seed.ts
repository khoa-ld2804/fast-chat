/* Deterministic forum room seed: curated posts, reactions and nested comments
 * mirroring the /design Forum specimen with live interactions enabled. */

import {
  createForumState,
  type ForumComment,
  type ForumCommentThread,
  type ForumPost,
  type ForumState,
} from "~/core/forum";
import type { ForumRoomOptions } from "./options";

const COMMENT_TIME = "2026-12-18T09:40:00.000Z";

function comment(
  input: Pick<
    ForumComment,
    | "id"
    | "postId"
    | "parentId"
    | "authorId"
    | "authorName"
    | "bodyMarkdown"
    | "createdAtLabel"
    | "score"
    | "depth"
  > &
    Partial<Pick<ForumComment, "createdAt" | "reactions" | "deletedAt" | "best">>,
): ForumComment {
  return {
    createdAt: COMMENT_TIME,
    reactions: [],
    deletedAt: null,
    ...input,
  };
}

function thread(
  comments: ForumComment[],
  rootIds: string[],
  childrenByParentId: Record<string, string[]>,
): ForumCommentThread {
  const byId: Record<string, ForumComment> = {};
  for (const item of comments) byId[item.id] = item;
  return { byId, rootIds, childrenByParentId };
}

function post(
  input: Omit<ForumPost, "roomId" | "deletedAt" | "pinned"> &
    Partial<Pick<ForumPost, "pinned" | "deletedAt">>,
  roomId: string,
): ForumPost {
  return { roomId, deletedAt: null, pinned: false, ...input };
}

export function buildForumSeed(
  roomId: string,
  options: ForumRoomOptions = {},
): ForumState {
  const state = createForumState(roomId, {
    viewerId: options.viewerId ?? "alex",
    viewerName: options.viewerName ?? "Alex Kim",
    canModerate: options.canModerate ?? false,
    sort: "top",
  });

  const responsivePost = post(
    {
      id: "post-responsive-replies",
      authorId: "maya",
      authorName: "Maya Chen",
      title: "How should nested replies feel in a 390px channel?",
      bodyMarkdown:
        "We are prototyping a **forum channel** for longer threads: tags, reactions and replies that stay readable on a phone.\n\nThoughts on indentation and where nesting should stop?\n\n- Keep actions under the content\n- Cap visual indent at 4 levels\n- Leave the reading column full-width",
      tags: ["design", "mobile", "forum"],
      createdAt: "2026-12-18T08:20:00.000Z",
      createdAtLabel: "2h ago",
      score: 184,
      pinned: true,
      reactions: [
        { emoji: "👍", count: 12, mine: false },
        { emoji: "🎉", count: 4, mine: false },
        { emoji: "👀", count: 2, mine: false },
      ],
      commentCount: 4,
    },
    roomId,
  );

  const responsiveThread = thread(
    [
      comment({
        id: "comment-jonas-root",
        postId: responsivePost.id,
        parentId: null,
        authorId: "jonas",
        authorName: "Jonas Berg",
        bodyMarkdown:
          "Should a pinned post sort above everything, or only inside the current filter?",
        createdAtLabel: "1h ago",
        score: 17,
        depth: 1,
        reactions: [{ emoji: "👍", count: 4, mine: false }],
      }),
      comment({
        id: "comment-priya",
        postId: responsivePost.id,
        parentId: "comment-jonas-root",
        authorId: "priya",
        authorName: "Priya Nair",
        bodyMarkdown:
          "Inside the current filter, with a quiet pin mark next to the title.",
        createdAtLabel: "39m ago",
        score: 11,
        depth: 2,
        best: true,
        reactions: [{ emoji: "👍", count: 2, mine: false }],
      }),
      comment({
        id: "comment-deleted-tomas",
        postId: responsivePost.id,
        parentId: "comment-jonas-root",
        authorId: "deleted",
        authorName: "Deleted user",
        bodyMarkdown: "",
        createdAtLabel: "48m ago",
        score: 0,
        depth: 2,
        deletedAt: "2026-12-18T09:52:00.000Z",
      }),
      comment({
        id: "comment-sofia-child",
        postId: responsivePost.id,
        parentId: "comment-deleted-tomas",
        authorId: "sofia",
        authorName: "Sofia Almeida",
        bodyMarkdown:
          "Inside the filter only. Pins should never jump the sort you picked.",
        createdAtLabel: "44m ago",
        score: 9,
        depth: 3,
        reactions: [{ emoji: "👍", count: 3, mine: false }],
      }),
      comment({
        id: "comment-sofia-root",
        postId: responsivePost.id,
        parentId: null,
        authorId: "sofia",
        authorName: "Sofia Almeida",
        bodyMarkdown:
          "Small ask: let tags filter the feed straight from the post card.",
        createdAtLabel: "35m ago",
        score: 5,
        depth: 1,
        reactions: [{ emoji: "👍", count: 1, mine: false }],
      }),
    ],
    ["comment-jonas-root", "comment-sofia-root"],
    {
      "comment-jonas-root": ["comment-priya", "comment-deleted-tomas"],
      "comment-deleted-tomas": ["comment-sofia-child"],
    },
  );

  const detailsPost = post(
    {
      id: "post-composer-details",
      authorId: "priya",
      authorName: "Priya Nair",
      title: "Small UX details that make a forum feel finished",
      bodyMarkdown:
        "A running list for the live slice. Vote for the ones that matter.\n\n1. Clear **Post** button once the title has text\n2. Reaction chips inline before Reply\n3. A calm tombstone that keeps the conversation readable\n4. `@mention` and #design links stay accessible\n\n> Compact chrome, full-width reading column.\n\nRaw HTML such as <script>alert(1)</script> must render as text, never run.\n\n[Docs](https://example.com/forum) · [Legacy](http://example.com/old) · [Blocked](javascript:alert(1))",
      tags: ["question", "showcase"],
      createdAt: "2026-12-18T09:05:00.000Z",
      createdAtLabel: "1h ago",
      score: 27,
      reactions: [
        { emoji: "👍", count: 6, mine: false },
        { emoji: "✅", count: 2, mine: false },
      ],
      commentCount: 1,
    },
    roomId,
  );

  const detailsThread = thread(
    [
      comment({
        id: "comment-theo-root",
        postId: detailsPost.id,
        parentId: null,
        authorId: "theo",
        authorName: "Theo Lindqvist",
        bodyMarkdown:
          "Voting for all four. The tombstone keeps the tree intact without pretending the message is still there.",
        createdAtLabel: "45m ago",
        score: 8,
        depth: 1,
        reactions: [{ emoji: "👍", count: 2, mine: false }],
      }),
      comment({
        id: "comment-removed-empty",
        postId: detailsPost.id,
        parentId: null,
        authorId: "deleted",
        authorName: "Deleted user",
        bodyMarkdown: "",
        createdAtLabel: "1h ago",
        score: 0,
        depth: 1,
        deletedAt: "2026-12-18T09:15:00.000Z",
      }),
    ],
    ["comment-theo-root", "comment-removed-empty"],
    {},
  );

  const checklistPost = post(
    {
      id: "post-release-checklist",
      authorId: "kenji",
      authorName: "Kenji Sato",
      title: "Release checklist for the forum slice",
      bodyMarkdown:
        "## Before we ship\n\n- Optimistic post, comment and vote states\n- Rollback on terminal errors\n- Collapse branch keeps hidden count\n- Tombstones keep their children\n\n```ts\nconst sort: ForumPostSort = \"top\";\n```",
      tags: ["bug", "idea"],
      createdAt: "2026-12-18T05:45:00.000Z",
      createdAtLabel: "5h ago",
      score: 9,
      reactions: [{ emoji: "👀", count: 3, mine: false }],
      commentCount: 0,
    },
    roomId,
  );

  state.postsById = {
    [responsivePost.id]: responsivePost,
    [detailsPost.id]: detailsPost,
    [checklistPost.id]: checklistPost,
  };
  state.commentsByPost = {
    [responsivePost.id]: responsiveThread,
    [detailsPost.id]: detailsThread,
  };
  state.postsById[responsivePost.id]!.commentCount = 4;
  state.postsById[detailsPost.id]!.commentCount = 1;
  return state;
}

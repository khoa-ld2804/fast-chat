/* Core forum tests — Node's built-in test runner (native TS stripping). */

import assert from "node:assert/strict";
import test from "node:test";
import {
  FORUM_COMMENT_BODY_BYTES_LIMIT,
  FORUM_MAX_DEPTH,
  FORUM_POST_BODY_BYTES_LIMIT,
  FORUM_POST_TITLE_LIMIT,
} from "../types.ts";
import {
  codePointLength,
  utf8ByteLength,
  validateCommentBody,
  validateDepth,
  validatePostBody,
  validatePostTitle,
  validateTags,
} from "../validation.ts";
import {
  ackCreateComment,
  ackCreatePost,
  ackVote,
  applyDeleteComment,
  applyDeletePost,
  applyReactionToggle,
  applyVote,
  beginCreateComment,
  beginCreatePost,
  clearForumError,
  createForumState,
  failCreateComment,
  failCreatePost,
  rollbackVote,
  setForumSort,
  toggleForumCollapse,
} from "../state.ts";
import { countForumComments, findForumComment, selectForumRoom } from "../selectors.ts";
import type { ForumComment, ForumPost, ForumState } from "../types.ts";

function seedState(): ForumState {
  let state = createForumState("design-review", {
    viewerId: "alex",
    viewerName: "Alex Kim",
  });
  const first = beginCreatePost(
    state,
    {
      clientPostId: "0190a8f0-1111-7000-8000-000000000001",
      title: "Low score post",
      bodyMarkdown: "hello",
      tags: ["question"],
    },
    { nowIso: "2026-12-18T08:00:00.000Z", label: "2h ago" },
  );
  state = ackCreatePost(first.state, "0190a8f0-1111-7000-8000-000000000001", {
    id: "p-low",
    roomId: "design-review",
    authorId: "maya",
    authorName: "Maya Chen",
    title: "Low score post",
    bodyMarkdown: "hello",
    tags: ["question"],
    createdAt: "2026-12-18T08:00:00.000Z",
    createdAtLabel: "2h ago",
    score: 2,
    pinned: false,
    deletedAt: null,
    reactions: [],
    commentCount: 0,
  });
  const second = beginCreatePost(
    state,
    {
      clientPostId: "0190a8f0-1111-7000-8000-000000000002",
      title: "High score post",
      bodyMarkdown: "world",
    },
    { nowIso: "2026-12-18T07:00:00.000Z", label: "3h ago" },
  );
  state = ackCreatePost(second.state, "0190a8f0-1111-7000-8000-000000000002", {
    id: "p-high",
    roomId: "design-review",
    authorId: "jonas",
    authorName: "Jonas Berg",
    title: "High score post",
    bodyMarkdown: "world",
    tags: [],
    createdAt: "2026-12-18T07:00:00.000Z",
    createdAtLabel: "3h ago",
    score: 12,
    pinned: false,
    deletedAt: null,
    reactions: [],
    commentCount: 0,
  });
  return state;
}

test("title validation trims, counts code points and rejects controls", () => {
  assert.equal(validatePostTitle("  Hello forum  ").value, "Hello forum");
  assert.equal(validatePostTitle("   ").error?.reason, "invalid_post_title");
  assert.equal(validatePostTitle("line\nbreak").error?.reason, "invalid_post_title");
  assert.equal(validatePostTitle("bad\u0000title").error?.reason, "invalid_post_title");
  const max = "😀".repeat(FORUM_POST_TITLE_LIMIT);
  assert.equal(codePointLength(max), FORUM_POST_TITLE_LIMIT);
  assert.equal(validatePostTitle(max).error, undefined);
  const tooLong = validatePostTitle("a".repeat(FORUM_POST_TITLE_LIMIT + 1));
  assert.equal(tooLong.error?.reason, "post_title_too_long");
  assert.equal(tooLong.error?.limit, FORUM_POST_TITLE_LIMIT);
  assert.equal(tooLong.error?.code, "invalid_argument");
});

test("body validation measures UTF-8 bytes and preserves content", () => {
  assert.equal(validatePostBody(""), null);
  assert.equal(validatePostBody("a".repeat(FORUM_POST_BODY_BYTES_LIMIT)), null);
  const tooLong = validatePostBody("a".repeat(FORUM_POST_BODY_BYTES_LIMIT + 1));
  assert.equal(tooLong?.reason, "post_body_too_long");
  assert.equal(tooLong?.limit, FORUM_POST_BODY_BYTES_LIMIT);
  // 4-byte emoji count against the byte budget.
  assert.ok(utf8ByteLength("😀") === 4);
  assert.equal(
    validatePostBody("😀".repeat(FORUM_POST_BODY_BYTES_LIMIT / 4 + 1))?.reason,
    "post_body_too_long",
  );
  assert.equal(validatePostBody("tab\tok\nnewline"), null);
  assert.equal(validatePostBody("carriage\rreturn")?.reason, "post_body_invalid");
});

test("comment bodies reject empty/whitespace, oversized bytes and controls without mutation", () => {
  assert.equal(validateCommentBody("   \n\t ")?.reason, "comment_body_empty");
  assert.equal(validateCommentBody("  keep spaces  "), null);
  assert.equal(
    validateCommentBody("😀".repeat(FORUM_COMMENT_BODY_BYTES_LIMIT / 4 + 1))?.reason,
    "comment_body_too_long",
  );
  assert.equal(validateCommentBody("bad\u0007bell")?.reason, "comment_body_invalid");
  assert.equal(validateCommentBody("valid\n\ttext"), null);
});

test("tags validate count, trim, whitespace and duplicates", () => {
  assert.deepEqual(validateTags([" mobile ", "forum"]).tags, ["mobile", "forum"]);
  assert.equal(validateTags(["a", "b", "c", "d", "e", "f"]).error?.reason, "too_many_tags");
  assert.equal(validateTags(["has space"]).error?.reason, "invalid_tag");
  assert.equal(validateTags(["dup", "dup"]).error?.reason, "invalid_tag");
  assert.equal(validateTags(["ok", "x".repeat(25)]).error?.reason, "invalid_tag");
  assert.equal(validateTags(["ok", "😀".repeat(24)]).error, undefined);
  assert.equal(validateDepth(FORUM_MAX_DEPTH), null);
  assert.equal(validateDepth(FORUM_MAX_DEPTH + 1)?.reason, "max_depth_exceeded");
});

test("optimistic post create is idempotent per client id and rolls back on failure", () => {
  const base = createForumState("design-review");
  const draft = {
    clientPostId: "0190a8f0-2222-7000-8000-000000000001",
    title: "  New topic  ",
    bodyMarkdown: "**body**",
    tags: ["idea"],
  };
  const first = beginCreatePost(base, draft, {
    nowIso: "2026-12-18T10:00:00.000Z",
    label: "now",
  });
  assert.ok(first.id);
  assert.equal(first.state.pendingPosts.length, 1);
  assert.equal(first.state.postsById[first.id!]?.title, "New topic");
  assert.equal(first.state.myVotes["post:" + first.id!] ?? "none", "none");
  const again = beginCreatePost(first.state, draft);
  assert.equal(again.id, first.id);
  assert.equal(again.state.pendingPosts.length, 1);

  const view = selectForumRoom(first.state);
  assert.equal(view.posts[0]?.id, first.id);
  assert.equal(view.posts[0]?.pending, true);

  // Invalid draft sets error and creates nothing.
  const invalid = beginCreatePost(base, {
    clientPostId: "0190a8f0-2222-7000-8000-000000000002",
    title: "",
  });
  assert.equal(invalid.state.error?.reason, "invalid_post_title");
  assert.equal(Object.keys(invalid.state.postsById).length, 0);

  const failed = failCreatePost(first.state, draft.clientPostId, {
    code: "invalid_argument",
    reason: "invalid_tag",
  });
  assert.equal(Object.keys(failed.postsById).length, 0);
  assert.equal(failed.pendingPosts.length, 0);
  assert.equal(failed.error?.reason, "invalid_tag");
  assert.equal(clearForumError(failed).error, null);
});

test("optimistic post ack remaps pending id and keeps existing comments", () => {
  let state = createForumState("design-review");
  const clientId = "0190a8f0-2222-7000-8000-000000000010";
  const begun = beginCreatePost(state, {
    clientPostId: clientId,
    title: "Draft",
    bodyMarkdown: "b",
  });
  const pendingId = begun.id!;
  state = begun.state;
  const comment = beginCreateComment(
    state,
    {
      clientCommentId: "0190a8f0-3333-7000-8000-000000000001",
      postId: pendingId,
      bodyMarkdown: "first comment",
    },
    { label: "now" },
  );
  state = comment.state;
  const serverPost: ForumPost = {
    id: "p-server",
    roomId: state.roomId,
    authorId: state.viewerId,
    authorName: state.viewerName,
    title: "Draft",
    bodyMarkdown: "b",
    tags: [],
    createdAt: "2026-12-18T10:00:00.000Z",
    createdAtLabel: "now",
    score: 0,
    pinned: false,
    deletedAt: null,
    reactions: [],
    commentCount: 0,
  };
  state = ackCreatePost(state, clientId, serverPost);
  assert.equal(state.postsById[pendingId], undefined);
  assert.equal(state.pendingPosts.length, 0);
  assert.equal(state.postsById["p-server"]?.commentCount, 1);
  assert.equal(state.commentsByPost["p-server"]?.byId[comment.id!]?.postId, "p-server");
  assert.equal(state.commentsByPost["p-server"]?.rootIds.length, 1);
});

test("nested comments enforce parent, post and max depth rules", () => {
  let state = seedState();
  const base = {
    clientCommentId: "0190a8f0-3333-7000-8000-000000000100",
    postId: "p-low",
    bodyMarkdown: "root",
  };
  const begun = beginCreateComment(state, base);
  assert.equal(begun.state.error, null);
  state = begun.state;
  // ack root with server id
  const serverRoot: ForumComment = {
    id: "c-root",
    postId: "p-low",
    parentId: null,
    authorId: "alex",
    authorName: "Alex Kim",
    bodyMarkdown: "root",
    createdAt: "2026-12-18T10:00:00.000Z",
    createdAtLabel: "now",
    score: 0,
    depth: 1,
    deletedAt: null,
    reactions: [],
  };
  state = ackCreateComment(state, base.clientCommentId, serverRoot);
  assert.equal(state.commentsByPost["p-low"]?.byId["c-root"]?.depth, 1);
  assert.equal(state.postsById["p-low"]?.commentCount, 1);

  // Missing post / cross post / missing parent / deleted parent.
  const missingPost = beginCreateComment(state, {
    ...base,
    clientCommentId: "0190a8f0-3333-7000-8000-000000000101",
    postId: "nope",
  });
  assert.equal(missingPost.state.error?.reason, "post_not_found");
  const missingParent = beginCreateComment(state, {
    ...base,
    clientCommentId: "0190a8f0-3333-7000-8000-000000000102",
    parentId: "nope",
  });
  assert.equal(missingParent.state.error?.reason, "comment_not_found");

  // Build a depth-8 chain then reject depth 9.
  let parentId = "c-root";
  let counter = 1;
  for (let depth = 2; depth <= FORUM_MAX_DEPTH; depth++) {
    const clientCommentId = `0190a8f0-3333-7000-8000-${String(200 + counter).padStart(12, "0")}`;
    const next = beginCreateComment(state, {
      clientCommentId,
      postId: "p-low",
      parentId,
      bodyMarkdown: `depth ${depth}`,
    });
    assert.equal(next.state.error, null, `depth ${depth} should be accepted`);
    state = next.state;
    const serverId = `c-${depth}`;
    state = ackCreateComment(state, clientCommentId, {
      id: serverId,
      postId: "p-low",
      parentId,
      authorId: "alex",
      authorName: "Alex Kim",
      bodyMarkdown: `depth ${depth}`,
      createdAt: "2026-12-18T10:01:00.000Z",
      createdAtLabel: "now",
      score: 0,
      depth,
      deletedAt: null,
      reactions: [],
    });
    parentId = serverId;
    counter++;
  }
  const overflow = beginCreateComment(state, {
    clientCommentId: "0190a8f0-3333-7000-8000-000000000999",
    postId: "p-low",
    parentId: "c-8",
    bodyMarkdown: "too deep",
  });
  assert.equal(overflow.state.error?.reason, "max_depth_exceeded");
  assert.equal(overflow.state.error?.limit, 8);

  // Deleted parent rejects replies.
  state = applyDeleteComment(state, "p-low", "c-2");
  assert.equal(state.error, null);
  assert.equal(state.commentsByPost["p-low"]?.byId["c-2"]?.deletedAt !== null, true);
  assert.equal(state.postsById["p-low"]?.commentCount, 7);
  const replyToDeleted = beginCreateComment(state, {
    clientCommentId: "0190a8f0-3333-7000-8000-000000000998",
    postId: "p-low",
    parentId: "c-2",
    bodyMarkdown: "no",
  });
  assert.equal(replyToDeleted.state.error?.reason, "comment_deleted");
});

test("comment failure rolls back its optimistic subtree only", () => {
  let state = seedState();
  const rootDraft = {
    clientCommentId: "0190a8f0-4444-7000-8000-000000000001",
    postId: "p-low",
    bodyMarkdown: "optimistic root",
  };
  const root = beginCreateComment(state, rootDraft);
  state = root.state;
  const child = beginCreateComment(state, {
    clientCommentId: "0190a8f0-4444-7000-8000-000000000002",
    postId: "p-low",
    parentId: root.id,
    bodyMarkdown: "child",
  });
  state = child.state;
  assert.equal(state.pendingComments.length, 2);
  assert.equal(state.postsById["p-low"]?.commentCount, 2);
  state = failCreateComment(state, rootDraft.clientCommentId, {
    code: "failed_precondition",
    reason: "conflict",
  });
  assert.equal(Object.keys(state.commentsByPost["p-low"]?.byId ?? {}).length, 0);
  assert.equal(state.pendingComments.length, 0);
  assert.equal(state.postsById["p-low"]?.commentCount, 0);
});

test("delete post and comment are permission-guarded tombstones that keep children", () => {
  let state = seedState();
  const added = beginCreateComment(
    state,
    {
      clientCommentId: "0190a8f0-5555-7000-8000-000000000001",
      postId: "p-low",
      bodyMarkdown: "mine",
    },
    { nowIso: "2026-12-18T10:00:00.000Z" },
  );
  state = ackCreateComment(added.state, "0190a8f0-5555-7000-8000-000000000001", {
    id: "c-mine",
    postId: "p-low",
    parentId: null,
    authorId: "alex",
    authorName: "Alex Kim",
    bodyMarkdown: "mine",
    createdAt: "2026-12-18T10:00:00.000Z",
    createdAtLabel: "now",
    score: 0,
    depth: 1,
    deletedAt: null,
    reactions: [],
  });
  state = applyDeleteComment(state, "p-low", "c-mine", {
    actorId: "maya",
    canModerate: false,
  });
  assert.equal(state.error?.code, "permission_denied");
  assert.equal(state.commentsByPost["p-low"]?.byId["c-mine"]?.deletedAt, null);

  state = applyDeleteComment(state, "p-low", "c-mine", {
    actorId: "alex",
    nowIso: "2026-12-18T10:05:00.000Z",
  });
  assert.equal(state.commentsByPost["p-low"]?.byId["c-mine"]?.bodyMarkdown, "");
  assert.notEqual(state.commentsByPost["p-low"]?.byId["c-mine"]?.deletedAt, null);

  const denied = applyDeletePost(state, "p-low", { actorId: "jonas" });
  assert.equal(denied.error?.reason, "not_allowed");
  const deleted = applyDeletePost(state, "p-low", {
    actorId: "maya",
    nowIso: "2026-12-18T10:06:00.000Z",
  });
  const tombstone = deleted.postsById["p-low"];
  assert.equal(tombstone?.title, "");
  assert.equal(tombstone?.bodyMarkdown, "");
  assert.equal(tombstone?.tags.length, 0);
  assert.ok(tombstone?.deletedAt);
  assert.ok(deleted.commentsByPost["p-low"]);
  assert.equal(deleted.error, null);
  // Deleting again is an idempotent no-op.
  const twice = applyDeletePost(deleted, "p-low");
  assert.equal(twice.postsById["p-low"]?.deletedAt, tombstone?.deletedAt);
});

test("votes are optimistic, toggle off, and rollback restores score", () => {
  let state = seedState();
  const key = "post:p-low";
  const before = state.postsById["p-low"]?.score;
  state = applyVote(state, "post", "p-low", "p-low", "up");
  assert.equal(state.postsById["p-low"]?.score, (before ?? 0) + 1);
  assert.equal(state.myVotes[key], "up");
  assert.equal(state.pendingVotes[key]?.previous, "none");
  // Same vote is a no-op.
  const same = applyVote(state, "post", "p-low", "p-low", "up");
  assert.equal(same, state);
  // Downvote from up is a -2 delta.
  state = applyVote(state, "post", "p-low", "p-low", "down");
  assert.equal(state.postsById["p-low"]?.score, (before ?? 0) - 1);
  // Roll back to previous (up).
  state = rollbackVote(state, key, { code: "not_found", reason: "post_not_found" });
  assert.equal(state.postsById["p-low"]?.score, (before ?? 0) + 1);
  assert.equal(state.myVotes[key], "up");
  assert.equal(state.pendingVotes[key], undefined);
  assert.equal(state.error?.reason, "post_not_found");
  // Clear vote and ack.
  state = applyVote(state, "post", "p-low", "p-low", "none");
  assert.equal(state.postsById["p-low"]?.score, before);
  state = ackVote(state, key);
  assert.equal(state.pendingVotes[key], undefined);
  // Votes on deleted targets fail.
  const deleted = applyDeletePost(state, "p-low", { actorId: "maya" });
  assert.equal(deleted.error, null);
  assert.ok(deleted.postsById["p-low"]?.deletedAt);
  const rejected = applyVote(deleted, "post", "p-low", "p-low", "up");
  assert.equal(rejected.error?.reason, "post_deleted");
  assert.equal(rejected.error?.code, "failed_precondition");
  // Invalid values are rejected.
  const invalid = applyVote(state, "post", "p-low", "p-low", "sideways" as never);
  assert.equal(invalid.error?.reason, "unsupported_value");
});

test("reaction chips toggle counts and mine without going negative", () => {
  let state = seedState();
  state = applyReactionToggle(state, "post", "p-low", "p-low", "👍");
  assert.deepEqual(state.postsById["p-low"]?.reactions, [
    { emoji: "👍", count: 1, mine: true },
  ]);
  state = applyReactionToggle(state, "post", "p-low", "p-low", "👍");
  assert.deepEqual(state.postsById["p-low"]?.reactions, []);
  state = applyReactionToggle(state, "post", "p-low", "p-low", "🎉");
  state = applyReactionToggle(state, "post", "p-low", "p-low", "🎉");
  state = applyReactionToggle(state, "post", "p-low", "p-low", "🎉");
  assert.deepEqual(state.postsById["p-low"]?.reactions, [
    { emoji: "🎉", count: 1, mine: true },
  ]);
  // Seed an existing count, then un-toggle.
  const withReaction = {
    ...state,
    postsById: {
      ...state.postsById,
      "p-low": {
        ...state.postsById["p-low"]!,
        reactions: [{ emoji: "❤️", count: 3, mine: true }],
      },
    },
  };
  const toggledOff = applyReactionToggle(withReaction, "post", "p-low", "p-low", "❤️");
  assert.deepEqual(toggledOff.postsById["p-low"]?.reactions, [
    { emoji: "❤️", count: 2, mine: false },
  ]);
});

test("sorting, collapse and selectors expose ordered posts and nested trees", () => {
  let state = seedState();
  const top = selectForumRoom(state);
  assert.deepEqual(top.posts.map((post) => post.id), ["p-high", "p-low"]);
  state = setForumSort(state, "new");
  const fresh = selectForumRoom(state);
  assert.deepEqual(fresh.posts.map((post) => post.id), ["p-low", "p-high"]);
  // Pinned does not override sort order (reserved field only).
  state = {
    ...state,
    postsById: {
      ...state.postsById,
      "p-low": { ...state.postsById["p-low"]!, pinned: true },
    },
  };
  assert.deepEqual(selectForumRoom(state).posts.map((post) => post.id), ["p-low", "p-high"]);

  state = toggleForumCollapse(state, "c-1");
  assert.deepEqual(state.collapsedIds, ["c-1"]);
  state = toggleForumCollapse(state, "c-1");
  assert.deepEqual(state.collapsedIds, []);
  state = toggleForumCollapse(state, "c-2", true);
  assert.deepEqual(state.collapsedIds, ["c-2"]);
});

test("selectors build nested comment trees and count non-deleted comments", () => {
  const state = seedState();
  const thread = {
    byId: {
      "c-root": {
        id: "c-root",
        postId: "p-low",
        parentId: null,
        authorId: "maya",
        authorName: "Maya Chen",
        bodyMarkdown: "root",
        createdAt: "2026-12-18T09:00:00.000Z",
        createdAtLabel: "1h ago",
        score: 3,
        depth: 1,
        deletedAt: null,
        reactions: [],
      },
      "c-reply": {
        id: "c-reply",
        postId: "p-low",
        parentId: "c-root",
        authorId: "alex",
        authorName: "Alex Kim",
        bodyMarkdown: "reply",
        createdAt: "2026-12-18T09:01:00.000Z",
        createdAtLabel: "1h ago",
        score: 1,
        depth: 2,
        deletedAt: null,
        reactions: [],
      },
      "c-gone": {
        id: "c-gone",
        postId: "p-low",
        parentId: "c-root",
        authorId: "jonas",
        authorName: "Jonas Berg",
        bodyMarkdown: "",
        createdAt: "2026-12-18T09:02:00.000Z",
        createdAtLabel: "1h ago",
        score: 0,
        depth: 2,
        deletedAt: "2026-12-18T09:03:00.000Z",
        reactions: [],
      },
    },
    rootIds: ["c-root"],
    childrenByParentId: { "c-root": ["c-reply", "c-gone"] },
  };
  const populated: ForumState = {
    ...state,
    commentsByPost: { ...state.commentsByPost, "p-low": thread },
    myVotes: { ...state.myVotes, "comment:c-reply": "down" },
    postsById: {
      ...state.postsById,
      "p-low": { ...state.postsById["p-low"]!, commentCount: 2 },
    },
  };
  const view = selectForumRoom(populated);
  const low = view.posts.find((post) => post.id === "p-low")!;
  assert.equal(low.comments.length, 1);
  assert.equal(low.comments[0]?.id, "c-root");
  assert.equal(low.comments[0]?.replies.length, 2);
  assert.equal(low.comments[0]?.replies[0]?.myVote, "down");
  assert.equal(low.comments[0]?.replies[1]?.deleted, true);
  assert.equal(countForumComments(low.comments), 2);
  assert.equal(findForumComment(low.comments, "c-reply")?.bodyMarkdown, "reply");
  assert.equal(findForumComment(low.comments, "missing"), null);
});

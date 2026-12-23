/* Optimistic forum vote, reaction, collapse, sort, and error mutations.
 * Owned by core/forum; pure TS with no DOM/Qwik access. */

import {
  forumError,
  forumVoteKey,
  type ForumError,
  type ForumReaction,
  type ForumState,
  type ForumTargetType,
  type ForumPostSort,
  type ForumVoteValue,
} from "./types.ts";
import {
  cloneThread,
  deletedReason,
  withError,
  withThread,
} from "./state-core.ts";

function voteDelta(value: ForumVoteValue): number {
  if (value === "up") return 1;
  if (value === "down") return -1;
  return 0;
}

export function applyVote(
  state: ForumState,
  targetType: ForumTargetType,
  postId: string,
  targetId: string,
  value: ForumVoteValue,
): ForumState {
  if (value !== "up" && value !== "down" && value !== "none") {
    return withError(
      state,
      forumError("invalid_argument", "unsupported_value"),
    );
  }
  const lookupId = targetType === "post" ? postId : targetId;
  const post = state.postsById[postId];
  if (!post) {
    return withError(
      state,
      forumError("not_found", "post_not_found", { field: "post_id" }),
    );
  }
  if (targetType === "post") {
    if (post.deletedAt) return withError(state, deletedReason("post"));
    const key = forumVoteKey("post", postId);
    const previous = state.myVotes[key] ?? "none";
    if (previous === value) return withError(state, null);
    const nextPosts = {
      ...state.postsById,
      [postId]: {
        ...post,
        score: post.score - voteDelta(previous) + voteDelta(value),
      },
    };
    return withError(
      {
        ...state,
        postsById: nextPosts,
        myVotes: { ...state.myVotes, [key]: value },
        pendingVotes: { ...state.pendingVotes, [key]: { value, previous } },
      },
      null,
    );
  }
  const thread = state.commentsByPost[postId];
  const comment = thread?.byId[lookupId];
  if (!thread || !comment) {
    return withError(
      state,
      forumError("not_found", "comment_not_found", { field: "comment_id" }),
    );
  }
  if (comment.deletedAt) return withError(state, deletedReason("comment"));
  const key = forumVoteKey("comment", lookupId);
  const previous = state.myVotes[key] ?? "none";
  if (previous === value) return withError(state, null);
  const nextThread = cloneThread(thread);
  nextThread.byId[lookupId] = {
    ...nextThread.byId[lookupId],
    score: comment.score - voteDelta(previous) + voteDelta(value),
  };
  const next = withThread(
    {
      ...state,
      commentsByPost: { ...state.commentsByPost, [postId]: nextThread },
      myVotes: { ...state.myVotes, [key]: value },
      pendingVotes: { ...state.pendingVotes, [key]: { value, previous } },
    },
    postId,
    nextThread,
  );
  return withError(next, null);
}

/** Clears optimistic vote marker after mock/server acknowledgement. */
export function ackVote(state: ForumState, key?: string): ForumState {
  if (key === undefined) {
    if (Object.keys(state.pendingVotes).length === 0)
      return withError(state, null);
    return withError({ ...state, pendingVotes: {} }, null);
  }
  if (!(key in state.pendingVotes)) return withError(state, null);
  const pendingVotes = { ...state.pendingVotes };
  delete pendingVotes[key];
  return withError({ ...state, pendingVotes }, null);
}

/** Rolls a failed optimistic vote back to its previous value and score. */
export function rollbackVote(
  state: ForumState,
  key: string,
  error?: ForumError,
): ForumState {
  const pending = state.pendingVotes[key];
  if (!pending) return withError(state, error ?? state.error);
  const separator = key.indexOf(":");
  const targetType = key.slice(0, separator) as ForumTargetType;
  const targetId = key.slice(separator + 1);
  const delta = voteDelta(pending.previous) - voteDelta(pending.value);
  const pendingVotes = { ...state.pendingVotes };
  delete pendingVotes[key];
  const myVotes = { ...state.myVotes, [key]: pending.previous };
  if (targetType === "post") {
    const post = state.postsById[targetId];
    if (!post)
      return withError({ ...state, pendingVotes, myVotes }, error ?? null);
    return withError(
      {
        ...state,
        pendingVotes,
        myVotes,
        postsById: {
          ...state.postsById,
          [targetId]: { ...post, score: post.score + delta },
        },
      },
      error ?? null,
    );
  }
  for (const [postId, thread] of Object.entries(state.commentsByPost)) {
    const comment = thread.byId[targetId];
    if (!comment) continue;
    const nextThread = cloneThread(thread);
    nextThread.byId[targetId] = { ...comment, score: comment.score + delta };
    const next = withThread(
      {
        ...state,
        commentsByPost: { ...state.commentsByPost, [postId]: nextThread },
        pendingVotes,
        myVotes,
      },
      postId,
      nextThread,
    );
    return withError(next, error ?? null);
  }
  return withError({ ...state, pendingVotes, myVotes }, error ?? null);
}

export function applyReactionToggle(
  state: ForumState,
  targetType: ForumTargetType,
  postId: string,
  targetId: string,
  emoji: string,
): ForumState {
  const trimmed = emoji.trim();
  if (!trimmed) {
    return withError(state, forumError("invalid_argument", "invalid_reaction"));
  }
  const post = state.postsById[postId];
  if (!post) {
    return withError(
      state,
      forumError("not_found", "post_not_found", { field: "post_id" }),
    );
  }
  if (targetType === "post") {
    if (post.deletedAt) return withError(state, deletedReason("post"));
    return withError(
      {
        ...state,
        postsById: {
          ...state.postsById,
          [postId]: {
            ...post,
            reactions: toggleReaction(post.reactions, trimmed),
          },
        },
      },
      null,
    );
  }
  const thread = state.commentsByPost[postId];
  const comment = thread?.byId[targetId];
  if (!thread || !comment) {
    return withError(
      state,
      forumError("not_found", "comment_not_found", { field: "comment_id" }),
    );
  }
  if (comment.deletedAt) return withError(state, deletedReason("comment"));
  const nextThread = cloneThread(thread);
  nextThread.byId[targetId] = {
    ...comment,
    reactions: toggleReaction(comment.reactions, trimmed),
  };
  return withError(withThread(state, postId, nextThread), null);
}

function toggleReaction(
  reactions: readonly ForumReaction[],
  emoji: string,
): ForumReaction[] {
  const existingIndex = reactions.findIndex(
    (reaction) => reaction.emoji === emoji,
  );
  if (existingIndex < 0) {
    return [
      ...reactions.map((r) => ({ ...r })),
      { emoji, count: 1, mine: true },
    ];
  }
  const existing = reactions[existingIndex];
  const next: ForumReaction[] = [];
  for (let i = 0; i < reactions.length; i++) {
    const reaction = reactions[i];
    if (i !== existingIndex) {
      next.push({ ...reaction });
      continue;
    }
    if (existing.mine) {
      const count = existing.count - 1;
      if (count > 0) next.push({ emoji, count, mine: false });
    } else {
      next.push({ emoji, count: existing.count + 1, mine: true });
    }
  }
  return next;
}

export function setForumSort(
  state: ForumState,
  sort: ForumPostSort,
): ForumState {
  const normalized = sort === "new" ? "new" : "top";
  if (state.sort === normalized) return withError(state, null);
  return withError({ ...state, sort: normalized }, null);
}

export function toggleForumCollapse(
  state: ForumState,
  commentId: string,
  force?: boolean,
): ForumState {
  const collapsed = state.collapsedIds.includes(commentId);
  const shouldCollapse = force ?? !collapsed;
  if (shouldCollapse === collapsed) return state;
  return {
    ...state,
    collapsedIds: shouldCollapse
      ? [...state.collapsedIds, commentId]
      : state.collapsedIds.filter((id) => id !== commentId),
  };
}

export function clearForumError(state: ForumState): ForumState {
  return state.error === null ? state : { ...state, error: null };
}

/* Pure optimistic forum transitions (proto ForumService semantics). Pure TS. */

import {
  FORUM_COMMENTS_PER_POST_LIMIT,
  forumError,
  forumVoteKey,
  type ForumComment,
  type ForumCommentDraft,
  type ForumCommentThread,
  type ForumError,
  type ForumPost,
  type ForumPostDraft,
  type ForumPostSort,
  type ForumReaction,
  type ForumState,
  type ForumTargetType,
  type ForumVoteValue,
} from "./types.ts";
import {
  validateCommentBody,
  validatePostBody,
  validatePostTitle,
  validateTags,
} from "./validation.ts";

export interface ForumInitOptions {
  viewerId?: string;
  viewerName?: string;
  canModerate?: boolean;
  sort?: ForumPostSort;
}

export function emptyCommentThread(): ForumCommentThread {
  return { byId: {}, rootIds: [], childrenByParentId: {} };
}

export function createForumState(roomId: string, options: ForumInitOptions = {}): ForumState {
  return {
    roomId,
    sort: options.sort ?? "top",
    postsById: {},
    commentsByPost: {},
    collapsedIds: [],
    myVotes: {},
    pendingPosts: [],
    pendingComments: [],
    pendingVotes: {},
    error: null,
    viewerId: options.viewerId ?? "alex",
    viewerName: options.viewerName ?? "Alex Kim",
    canModerate: options.canModerate ?? false,
  };
}

function withError(state: ForumState, error: ForumError | null): ForumState {
  return state.error === error ? state : { ...state, error };
}

function cloneThread(thread: ForumCommentThread | undefined): ForumCommentThread {
  if (!thread) return emptyCommentThread();
  const children: Record<string, string[]> = {};
  for (const [key, ids] of Object.entries(thread.childrenByParentId)) {
    children[key] = [...ids];
  }
  return {
    byId: { ...thread.byId },
    rootIds: [...thread.rootIds],
    childrenByParentId: children,
    ...(thread.nextCursorByParent
      ? { nextCursorByParent: { ...thread.nextCursorByParent } }
      : {}),
  };
}

function countNonDeletedComments(thread: ForumCommentThread): number {
  let count = 0;
  for (const comment of Object.values(thread.byId)) {
    if (!comment.deletedAt) count++;
  }
  return count;
}

/** Keeps the denormalized post comment_count equal to non-deleted comments. */
function withThread(
  state: ForumState,
  postId: string,
  thread: ForumCommentThread,
): ForumState {
  const post = state.postsById[postId];
  if (!post) return state;
  return {
    ...state,
    commentsByPost: { ...state.commentsByPost, [postId]: thread },
    postsById: {
      ...state.postsById,
      [postId]: { ...post, commentCount: countNonDeletedComments(thread) },
    },
  };
}

function deletedReason(targetType: ForumTargetType): ForumError {
  return targetType === "post"
    ? forumError("failed_precondition", "post_deleted", { field: "post_id" })
    : forumError("failed_precondition", "comment_deleted", { field: "comment_id" });
}

/* ------------------------------------------------------------------ */
/* Posts                                                              */
/* ------------------------------------------------------------------ */

export interface BeginCreatePostOptions {
  nowIso?: string;
  label?: string;
}

export function beginCreatePost(
  state: ForumState,
  draft: ForumPostDraft,
  options: BeginCreatePostOptions = {},
): { state: ForumState; id?: string } {
  const clientId = draft.clientPostId;
  const existing = state.pendingPosts.find((entry) => entry.clientId === clientId);
  if (existing) {
    return { state: withError(state, null), id: existing.entityId };
  }
  const title = validatePostTitle(draft.title);
  if (title.error) return { state: withError(state, title.error) };
  const bodyError = validatePostBody(draft.bodyMarkdown ?? "");
  if (bodyError) return { state: withError(state, bodyError) };
  const tagResult = validateTags(draft.tags);
  if (tagResult.error) return { state: withError(state, tagResult.error) };

  const nowIso = options.nowIso ?? new Date().toISOString();
  const id = `pending:${clientId}`;
  const post: ForumPost = {
    id,
    roomId: state.roomId,
    authorId: state.viewerId,
    authorName: state.viewerName,
    title: title.value,
    bodyMarkdown: draft.bodyMarkdown ?? "",
    tags: tagResult.tags,
    createdAt: nowIso,
    createdAtLabel: options.label ?? "now",
    score: 0,
    pinned: false,
    deletedAt: null,
    reactions: [],
    commentCount: 0,
  };
  return {
    id,
    state: {
      ...state,
      postsById: { ...state.postsById, [id]: post },
      pendingPosts: [
        ...state.pendingPosts,
        { clientId, entityId: id, createdAt: nowIso },
      ],
      error: null,
    },
  };
}

export function ackCreatePost(
  state: ForumState,
  clientPostId: string,
  serverPost: ForumPost,
): ForumState {
  const pending = state.pendingPosts.find((entry) => entry.clientId === clientPostId);
  if (!pending) return withError(state, null);
  const posts: Record<string, ForumPost> = { ...state.postsById };
  delete posts[pending.entityId];
  const thread = state.commentsByPost[pending.entityId];
  const comments = { ...state.commentsByPost };
  delete comments[pending.entityId];
  if (thread) {
    const remapped = cloneThread(thread);
    for (const comment of Object.values(remapped.byId)) {
      comment.postId = serverPost.id;
    }
    comments[serverPost.id] = remapped;
    serverPost = { ...serverPost, commentCount: countNonDeletedComments(remapped) };
  }
  posts[serverPost.id] = serverPost;
  return {
    ...state,
    postsById: posts,
    commentsByPost: comments,
    pendingPosts: state.pendingPosts.filter((entry) => entry.clientId !== clientPostId),
    error: null,
  };
}

export function failCreatePost(
  state: ForumState,
  clientPostId: string,
  error: ForumError,
): ForumState {
  const pending = state.pendingPosts.find((entry) => entry.clientId === clientPostId);
  if (!pending) return state;
  const posts = { ...state.postsById };
  delete posts[pending.entityId];
  const comments = { ...state.commentsByPost };
  delete comments[pending.entityId];
  const liveCommentIds = new Set<string>();
  for (const thread of Object.values(comments)) {
    for (const comment of Object.values(thread.byId)) liveCommentIds.add(comment.id);
  }
  return {
    ...state,
    postsById: posts,
    commentsByPost: comments,
    pendingPosts: state.pendingPosts.filter((entry) => entry.clientId !== clientPostId),
    pendingComments: state.pendingComments.filter((entry) =>
      liveCommentIds.has(entry.entityId),
    ),
    error,
  };
}

export interface DeletePostOptions {
  actorId?: string;
  canModerate?: boolean;
  nowIso?: string;
}

/** Soft-delete a post: clears title/body/tags but keeps the comment tree. */
export function applyDeletePost(
  state: ForumState,
  postId: string,
  options: DeletePostOptions = {},
): ForumState {
  const post = state.postsById[postId];
  if (!post) {
    return withError(
      state,
      forumError("not_found", "post_not_found", { field: "post_id" }),
    );
  }
  if (post.deletedAt) return withError(state, null);
  const actorId = options.actorId ?? state.viewerId;
  const canModerate = options.canModerate ?? state.canModerate;
  if (post.authorId !== actorId && !canModerate) {
    return withError(state, forumError("permission_denied", "not_allowed"));
  }
  const tombstone: ForumPost = {
    ...post,
    title: "",
    bodyMarkdown: "",
    tags: [],
    pinned: false,
    reactions: [],
    deletedAt: options.nowIso ?? new Date().toISOString(),
  };
  return withError(
    { ...state, postsById: { ...state.postsById, [postId]: tombstone } },
    null,
  );
}

/* ------------------------------------------------------------------ */
/* Comments                                                           */
/* ------------------------------------------------------------------ */

export interface BeginCreateCommentOptions {
  nowIso?: string;
  label?: string;
}

export function beginCreateComment(
  state: ForumState,
  draft: ForumCommentDraft,
  options: BeginCreateCommentOptions = {},
): { state: ForumState; id?: string } {
  const clientId = draft.clientCommentId;
  const existing = state.pendingComments.find((entry) => entry.clientId === clientId);
  if (existing) {
    return { state: withError(state, null), id: existing.entityId };
  }
  const post = state.postsById[draft.postId];
  if (!post) {
    return {
      state: withError(
        state,
        forumError("not_found", "post_not_found", { field: "post_id" }),
      ),
    };
  }
  if (post.deletedAt) {
    return {
      state: withError(
        state,
        forumError("failed_precondition", "post_deleted", { field: "post_id" }),
      ),
    };
  }
  const threadBefore = state.commentsByPost[draft.postId];
  const parentId = draft.parentId ?? null;
  let depth = 1;
  if (parentId !== null) {
    const parent = threadBefore?.byId[parentId];
    if (!parent) {
      return {
        state: withError(
          state,
          forumError("not_found", "comment_not_found", { field: "parent_comment_id" }),
        ),
      };
    }
    if (parent.postId !== draft.postId) {
      return {
        state: withError(
          state,
          forumError("invalid_argument", "parent_post_mismatch", {
            field: "parent_comment_id",
          }),
        ),
      };
    }
    if (parent.deletedAt) {
      return {
        state: withError(
          state,
          forumError("failed_precondition", "comment_deleted", {
            field: "parent_comment_id",
          }),
        ),
      };
    }
    depth = parent.depth + 1;
    if (depth > 8) {
      return {
        state: withError(
          state,
          forumError("failed_precondition", "max_depth_exceeded", {
            field: "parent_comment_id",
            limit: 8,
          }),
        ),
      };
    }
  }
  const bodyError = validateCommentBody(draft.bodyMarkdown);
  if (bodyError) return { state: withError(state, bodyError) };
  const thread = cloneThread(threadBefore);
  if (countNonDeletedComments(thread) >= FORUM_COMMENTS_PER_POST_LIMIT) {
    return {
      state: withError(
        state,
        forumError("resource_exhausted", "post_full", {
          field: "post_id",
          limit: FORUM_COMMENTS_PER_POST_LIMIT,
        }),
      ),
    };
  }
  const nowIso = options.nowIso ?? new Date().toISOString();
  const id = `pending:${clientId}`;
  const comment: ForumComment = {
    id,
    postId: draft.postId,
    parentId,
    authorId: state.viewerId,
    authorName: state.viewerName,
    bodyMarkdown: draft.bodyMarkdown,
    createdAt: nowIso,
    createdAtLabel: options.label ?? "now",
    score: 0,
    depth,
    deletedAt: null,
    reactions: [],
  };
  thread.byId[id] = comment;
  if (parentId === null) {
    thread.rootIds.push(id);
  } else {
    const siblings = thread.childrenByParentId[parentId] ?? [];
    thread.childrenByParentId[parentId] = [...siblings, id];
  }
  const next = withThread(state, draft.postId, thread);
  return {
    id,
    state: {
      ...next,
      pendingComments: [
        ...next.pendingComments,
        { clientId, entityId: id, createdAt: nowIso },
      ],
      error: null,
    },
  };
}

function remapCommentId(thread: ForumCommentThread, fromId: string, toId: string): void {
  const comment = thread.byId[fromId];
  if (!comment) return;
  delete thread.byId[fromId];
  comment.id = toId;
  thread.byId[toId] = comment;
  const rootIndex = thread.rootIds.indexOf(fromId);
  if (rootIndex >= 0) thread.rootIds[rootIndex] = toId;
  const parentKey = comment.parentId ?? "";
  if (thread.childrenByParentId[parentKey]) {
    thread.childrenByParentId[parentKey] = thread.childrenByParentId[parentKey].map((id) =>
      id === fromId ? toId : id,
    );
  }
  if (thread.childrenByParentId[fromId]) {
    thread.childrenByParentId[toId] = thread.childrenByParentId[fromId];
    delete thread.childrenByParentId[fromId];
    for (const childId of thread.childrenByParentId[toId]) {
      const child = thread.byId[childId];
      if (child) child.parentId = toId;
    }
  }
}

export function ackCreateComment(
  state: ForumState,
  clientCommentId: string,
  serverComment: ForumComment,
): ForumState {
  const pending = state.pendingComments.find((entry) => entry.clientId === clientCommentId);
  if (!pending) return withError(state, null);
  const thread = cloneThread(state.commentsByPost[serverComment.postId]);
  if (pending.entityId !== serverComment.id) {
    remapCommentId(thread, pending.entityId, serverComment.id);
  }
  const previous = thread.byId[serverComment.id];
  // Preserve any already-attached optimistic replies unless the server changes parent/depth.
  thread.byId[serverComment.id] = {
    ...serverComment,
    depth: previous?.depth ?? serverComment.depth,
  };
  const next = withThread(
    {
      ...state,
      pendingComments: state.pendingComments.filter(
        (entry) => entry.clientId !== clientCommentId,
      ),
    },
    serverComment.postId,
    thread,
  );
  return withError(next, null);
}

function removeOptimisticSubtree(
  thread: ForumCommentThread,
  commentId: string,
): void {
  const comment = thread.byId[commentId];
  if (!comment) return;
  const childIds = thread.childrenByParentId[commentId] ?? [];
  for (const childId of [...childIds]) {
    removeOptimisticSubtree(thread, childId);
  }
  delete thread.byId[commentId];
  delete thread.childrenByParentId[commentId];
  const rootIndex = thread.rootIds.indexOf(commentId);
  if (rootIndex >= 0) thread.rootIds.splice(rootIndex, 1);
  const parentKey = comment.parentId ?? "";
  if (thread.childrenByParentId[parentKey]) {
    thread.childrenByParentId[parentKey] = thread.childrenByParentId[parentKey].filter(
      (id) => id !== commentId,
    );
  }
}

export function failCreateComment(
  state: ForumState,
  clientCommentId: string,
  error: ForumError,
): ForumState {
  const pending = state.pendingComments.find((entry) => entry.clientId === clientCommentId);
  if (!pending) return state;
  let postId = "";
  for (const [candidatePostId, thread] of Object.entries(state.commentsByPost)) {
    if (thread.byId[pending.entityId]) {
      postId = candidatePostId;
      break;
    }
  }
  if (!postId) {
    return {
      ...state,
      pendingComments: state.pendingComments.filter(
        (entry) => entry.clientId !== clientCommentId,
      ),
      error,
    };
  }
  const thread = cloneThread(state.commentsByPost[postId]);
  removeOptimisticSubtree(thread, pending.entityId);
  const removedPendingIds = new Set(
    state.pendingComments
      .filter((entry) => entry.entityId === pending.entityId)
      .map((entry) => entry.clientId),
  );
  const next = withThread(
    {
      ...state,
      pendingComments: state.pendingComments.filter(
        (entry) =>
          entry.clientId !== clientCommentId &&
          !removedPendingIds.has(entry.clientId) &&
          !!thread.byId[entry.entityId],
      ),
    },
    postId,
    thread,
  );
  return withError(next, error);
}

export interface DeleteCommentOptions {
  actorId?: string;
  canModerate?: boolean;
  nowIso?: string;
}

/** Soft-delete a comment: clears body/score/reactions, keeps children. */
export function applyDeleteComment(
  state: ForumState,
  postId: string,
  commentId: string,
  options: DeleteCommentOptions = {},
): ForumState {
  const thread = state.commentsByPost[postId];
  const comment = thread?.byId[commentId];
  if (!thread || !comment) {
    return withError(
      state,
      forumError("not_found", "comment_not_found", { field: "comment_id" }),
    );
  }
  if (comment.deletedAt) return withError(state, null);
  const actorId = options.actorId ?? state.viewerId;
  const canModerate = options.canModerate ?? state.canModerate;
  if (comment.authorId !== actorId && !canModerate) {
    return withError(state, forumError("permission_denied", "not_allowed"));
  }
  const nextThread = cloneThread(thread);
  const target = nextThread.byId[commentId];
  nextThread.byId[commentId] = {
    ...target,
    bodyMarkdown: "",
    score: 0,
    reactions: [],
    best: false,
    deletedAt: options.nowIso ?? new Date().toISOString(),
  };
  const myVotes = { ...state.myVotes };
  myVotes[forumVoteKey("comment", commentId)] = "none";
  const next = withThread({ ...state, myVotes }, postId, nextThread);
  return withError(next, null);
}

/* ------------------------------------------------------------------ */
/* Votes, reactions, collapse and sort                                */
/* ------------------------------------------------------------------ */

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
    return withError(state, forumError("invalid_argument", "unsupported_value"));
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
    if (Object.keys(state.pendingVotes).length === 0) return withError(state, null);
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
    if (!post) return withError({ ...state, pendingVotes, myVotes }, error ?? null);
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
      { ...state, commentsByPost: { ...state.commentsByPost, [postId]: nextThread }, pendingVotes, myVotes },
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
          [postId]: { ...post, reactions: toggleReaction(post.reactions, trimmed) },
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
  return withError(
    withThread(state, postId, nextThread),
    null,
  );
}

function toggleReaction(
  reactions: readonly ForumReaction[],
  emoji: string,
): ForumReaction[] {
  const existingIndex = reactions.findIndex((reaction) => reaction.emoji === emoji);
  if (existingIndex < 0) {
    return [...reactions.map((r) => ({ ...r })), { emoji, count: 1, mine: true }];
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

export function setForumSort(state: ForumState, sort: ForumPostSort): ForumState {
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

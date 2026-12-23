/* Optimistic forum comment mutations: create, acknowledge, fail, and soft-delete.
 * Owned by core/forum; pure TS with no DOM/Qwik access. */

import {
  FORUM_COMMENTS_PER_POST_LIMIT,
  forumError,
  forumVoteKey,
  type ForumComment,
  type ForumCommentDraft,
  type ForumCommentThread,
  type ForumError,
  type ForumState,
} from "./types.ts";
import { validateCommentBody } from "./validation.ts";
import {
  cloneThread,
  countNonDeletedComments,
  withError,
  withThread,
} from "./state-core.ts";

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
  const existing = state.pendingComments.find(
    (entry) => entry.clientId === clientId,
  );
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
          forumError("not_found", "comment_not_found", {
            field: "parent_comment_id",
          }),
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

function remapCommentId(
  thread: ForumCommentThread,
  fromId: string,
  toId: string,
): void {
  const comment = thread.byId[fromId];
  if (!comment) return;
  delete thread.byId[fromId];
  comment.id = toId;
  thread.byId[toId] = comment;
  const rootIndex = thread.rootIds.indexOf(fromId);
  if (rootIndex >= 0) thread.rootIds[rootIndex] = toId;
  const parentKey = comment.parentId ?? "";
  if (thread.childrenByParentId[parentKey]) {
    thread.childrenByParentId[parentKey] = thread.childrenByParentId[
      parentKey
    ].map((id) => (id === fromId ? toId : id));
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
  const pending = state.pendingComments.find(
    (entry) => entry.clientId === clientCommentId,
  );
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
    thread.childrenByParentId[parentKey] = thread.childrenByParentId[
      parentKey
    ].filter((id) => id !== commentId);
  }
}

export function failCreateComment(
  state: ForumState,
  clientCommentId: string,
  error: ForumError,
): ForumState {
  const pending = state.pendingComments.find(
    (entry) => entry.clientId === clientCommentId,
  );
  if (!pending) return state;
  let postId = "";
  for (const [candidatePostId, thread] of Object.entries(
    state.commentsByPost,
  )) {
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

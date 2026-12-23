/* Shared forum state primitives and immutable update helpers.
 * Owned by core/forum; pure TS with no DOM/Qwik access. */

import {
  forumError,
  type ForumCommentThread,
  type ForumError,
  type ForumPostSort,
  type ForumState,
  type ForumTargetType,
} from "./types.ts";

export interface ForumInitOptions {
  viewerId?: string;
  viewerName?: string;
  canModerate?: boolean;
  sort?: ForumPostSort;
}

export function emptyCommentThread(): ForumCommentThread {
  return { byId: {}, rootIds: [], childrenByParentId: {} };
}

export function createForumState(
  roomId: string,
  options: ForumInitOptions = {},
): ForumState {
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

export function withError(
  state: ForumState,
  error: ForumError | null,
): ForumState {
  return state.error === error ? state : { ...state, error };
}

export function cloneThread(
  thread: ForumCommentThread | undefined,
): ForumCommentThread {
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

export function countNonDeletedComments(thread: ForumCommentThread): number {
  let count = 0;
  for (const comment of Object.values(thread.byId)) {
    if (!comment.deletedAt) count++;
  }
  return count;
}

/** Keeps the denormalized post comment_count equal to non-deleted comments. */
export function withThread(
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

export function deletedReason(targetType: ForumTargetType): ForumError {
  return targetType === "post"
    ? forumError("failed_precondition", "post_deleted", { field: "post_id" })
    : forumError("failed_precondition", "comment_deleted", {
        field: "comment_id",
      });
}

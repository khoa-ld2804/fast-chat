/* Optimistic forum post mutations: create, acknowledge, fail, and soft-delete.
 * Owned by core/forum; pure TS with no DOM/Qwik access. */

import {
  forumError,
  type ForumError,
  type ForumPost,
  type ForumPostDraft,
  type ForumState,
} from "./types.ts";
import {
  validatePostBody,
  validatePostTitle,
  validateTags,
} from "./validation.ts";
import {
  cloneThread,
  countNonDeletedComments,
  withError,
} from "./state-core.ts";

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
  const existing = state.pendingPosts.find(
    (entry) => entry.clientId === clientId,
  );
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
  const pending = state.pendingPosts.find(
    (entry) => entry.clientId === clientPostId,
  );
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
    serverPost = {
      ...serverPost,
      commentCount: countNonDeletedComments(remapped),
    };
  }
  posts[serverPost.id] = serverPost;
  return {
    ...state,
    postsById: posts,
    commentsByPost: comments,
    pendingPosts: state.pendingPosts.filter(
      (entry) => entry.clientId !== clientPostId,
    ),
    error: null,
  };
}

export function failCreatePost(
  state: ForumState,
  clientPostId: string,
  error: ForumError,
): ForumState {
  const pending = state.pendingPosts.find(
    (entry) => entry.clientId === clientPostId,
  );
  if (!pending) return state;
  const posts = { ...state.postsById };
  delete posts[pending.entityId];
  const comments = { ...state.commentsByPost };
  delete comments[pending.entityId];
  const liveCommentIds = new Set<string>();
  for (const thread of Object.values(comments)) {
    for (const comment of Object.values(thread.byId))
      liveCommentIds.add(comment.id);
  }
  return {
    ...state,
    postsById: posts,
    commentsByPost: comments,
    pendingPosts: state.pendingPosts.filter(
      (entry) => entry.clientId !== clientPostId,
    ),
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

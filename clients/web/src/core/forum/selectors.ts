/* Derived forum view data; no Map/Set so it stays serializable. Pure TS. */

import type {
  ForumComment,
  ForumCommentThread,
  ForumError,
  ForumPost,
  ForumPostSort,
  ForumReaction,
  ForumState,
  ForumVoteValue,
} from "./types.ts";
import { forumVoteKey } from "./types.ts";

export interface ForumCommentView {
  id: string;
  postId: string;
  parentId: string | null;
  authorId: string;
  authorName: string;
  bodyMarkdown: string;
  createdAt: string;
  createdAtLabel: string;
  score: number;
  depth: number;
  deleted: boolean;
  reactions: ForumReaction[];
  best: boolean;
  myVote: ForumVoteValue;
  replies: ForumCommentView[];
  pending: boolean;
}

export interface ForumPostView {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  bodyMarkdown: string;
  tags: string[];
  createdAt: string;
  createdAtLabel: string;
  score: number;
  pinned: boolean;
  deleted: boolean;
  reactions: ForumReaction[];
  commentCount: number;
  myVote: ForumVoteValue;
  pending: boolean;
  comments: ForumCommentView[];
}

export interface ForumRoomView {
  roomId: string;
  sort: ForumPostSort;
  viewerId: string;
  viewerName: string;
  canModerate: boolean;
  posts: ForumPostView[];
  collapsedIds: string[];
  pendingPostCount: number;
  pendingCommentCount: number;
  error: ForumError | null;
}

function buildCommentTree(
  thread: ForumCommentThread | undefined,
  postId: string,
  parentId: string | null,
  state: ForumState,
  pendingIds: Set<string>,
): ForumCommentView[] {
  if (!thread) return [];
  const ids =
    parentId === null
      ? thread.rootIds
      : (thread.childrenByParentId[parentId] ?? []);
  const views: ForumCommentView[] = [];
  for (const id of ids) {
    const comment: ForumComment | undefined = thread.byId[id];
    if (!comment || comment.postId !== postId) continue;
    views.push({
      id: comment.id,
      postId: comment.postId,
      parentId: comment.parentId,
      authorId: comment.authorId,
      authorName: comment.authorName,
      bodyMarkdown: comment.bodyMarkdown,
      createdAt: comment.createdAt,
      createdAtLabel: comment.createdAtLabel,
      score: comment.score,
      depth: comment.depth,
      deleted: comment.deletedAt !== null,
      reactions: comment.reactions,
      best: comment.best === true,
      myVote: state.myVotes[forumVoteKey("comment", id)] ?? "none",
      replies: buildCommentTree(thread, postId, id, state, pendingIds),
      pending: id.startsWith("pending:") || pendingIds.has(id),
    });
  }
  return views;
}

function comparePosts(a: ForumPost, b: ForumPost, sort: ForumPostSort): number {
  if (sort === "new") {
    const byTime = b.createdAt.localeCompare(a.createdAt);
    if (byTime !== 0) return byTime;
    if (b.score !== a.score) return b.score - a.score;
  } else {
    if (b.score !== a.score) return b.score - a.score;
    const byTime = b.createdAt.localeCompare(a.createdAt);
    if (byTime !== 0) return byTime;
  }
  return a.id.localeCompare(b.id);
}

export function selectForumRoom(state: ForumState): ForumRoomView {
  const pendingPostIds = new Set(state.pendingPosts.map((entry) => entry.entityId));
  const pendingCommentIds = new Set(
    state.pendingComments.map((entry) => entry.entityId),
  );
  const posts = Object.values(state.postsById)
    .filter((post): post is ForumPost => !!post && post.roomId === state.roomId)
    .sort((a, b) => comparePosts(a, b, state.sort))
    .map<ForumPostView>((post) => ({
      id: post.id,
      authorId: post.authorId,
      authorName: post.authorName,
      title: post.title,
      bodyMarkdown: post.bodyMarkdown,
      tags: post.tags,
      createdAt: post.createdAt,
      createdAtLabel: post.createdAtLabel,
      score: post.score,
      pinned: post.pinned,
      deleted: post.deletedAt !== null,
      reactions: post.reactions,
      commentCount: post.commentCount,
      myVote: state.myVotes[forumVoteKey("post", post.id)] ?? "none",
      pending: post.id.startsWith("pending:") || pendingPostIds.has(post.id),
      comments: buildCommentTree(
        state.commentsByPost[post.id],
        post.id,
        null,
        state,
        pendingCommentIds,
      ),
    }));
  return {
    roomId: state.roomId,
    sort: state.sort,
    viewerId: state.viewerId,
    viewerName: state.viewerName,
    canModerate: state.canModerate,
    posts,
    collapsedIds: state.collapsedIds,
    pendingPostCount: state.pendingPosts.length,
    pendingCommentCount: state.pendingComments.length,
    error: state.error,
  };
}

export function countForumComments(comments: readonly ForumCommentView[]): number {
  return comments.reduce(
    (total, comment) => total + (comment.deleted ? 0 : 1) + countForumComments(comment.replies),
    0,
  );
}

export function findForumComment(
  comments: readonly ForumCommentView[],
  commentId: string,
): ForumCommentView | null {
  for (const comment of comments) {
    if (comment.id === commentId) return comment;
    const nested = findForumComment(comment.replies, commentId);
    if (nested) return nested;
  }
  return null;
}

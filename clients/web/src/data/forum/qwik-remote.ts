/* Remote backend bridge for the Qwik forum controller: API mapping and
 * forum/comment reconciliation. Owned by data/forum; no module-level DOM access. */

import { getMockApi } from "~/data/api/qwik";
import { ChatApiError } from "~/core/api/errors";
import type {
  ForumComment as ApiComment,
  ForumPost as ApiPost,
} from "~/core/api/types";
import { getUser } from "~/lib/mock/users";
import { emptyCommentThread } from "~/core/forum";
import type {
  ForumComment,
  ForumCommentThread,
  ForumError,
  ForumPost,
  ForumPostSort,
  ForumState,
  ForumVoteValue,
} from "~/core/forum";

function authorName(authorId: string): string {
  try {
    return getUser(authorId).name;
  } catch {
    return authorId;
  }
}

function timeLabel(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function mapApiPost(p: ApiPost): ForumPost {
  return {
    id: p.id,
    roomId: p.roomId,
    authorId: p.authorId,
    authorName: authorName(p.authorId),
    title: p.title,
    bodyMarkdown: p.body,
    tags: p.tags,
    createdAt: p.createdAt,
    createdAtLabel: timeLabel(p.createdAt),
    score: p.score,
    pinned: p.pinned,
    deletedAt: p.deletedAt ?? null,
    reactions: [],
    commentCount: p.commentCount,
  };
}

export function mapApiComment(c: ApiComment): ForumComment {
  return {
    id: c.id,
    postId: c.postId,
    parentId: c.parentCommentId || null,
    authorId: c.authorId,
    authorName: authorName(c.authorId),
    bodyMarkdown: c.body,
    createdAt: c.createdAt,
    createdAtLabel: timeLabel(c.createdAt),
    score: c.score,
    depth: c.depth,
    deletedAt: c.deletedAt ?? null,
    reactions: [],
  };
}

export function forumErrorFrom(error: unknown): ForumError {
  if (error instanceof ChatApiError) {
    const code: ForumError["code"] =
      error.code === "permission_denied"
        ? "permission_denied"
        : error.code === "not_found"
          ? "not_found"
          : error.code === "failed_precondition"
            ? "failed_precondition"
            : error.code === "resource_exhausted"
              ? "resource_exhausted"
              : "invalid_argument";
    return {
      code,
      reason: error.reason,
      ...(error.field ? { field: error.field } : {}),
      ...(error.limit !== undefined ? { limit: error.limit } : {}),
      ...(error.retryable ? { retryable: true } : {}),
    };
  }
  return {
    code: "failed_precondition",
    reason: "unavailable",
    retryable: true,
  };
}

export function buildRemoteForumState(
  current: ForumState,
  posts: ForumPost[],
): ForumState {
  const postsById: Record<string, ForumPost> = {};
  for (const post of posts) postsById[post.id] = post;
  const commentsByPost: Record<string, ForumCommentThread> = {};
  for (const post of posts) {
    const thread = current.commentsByPost[post.id];
    if (thread) commentsByPost[post.id] = thread;
  }
  return {
    ...current,
    postsById,
    commentsByPost,
    error: null,
    pendingPosts: [],
    pendingComments: [],
    pendingVotes: {},
  };
}

export function mergeRemoteComments(
  current: ForumState,
  postId: string,
  list: readonly ApiComment[],
): ForumState {
  const thread = emptyCommentThread();
  const existing = current.commentsByPost[postId];
  const pendingIds = new Set(
    current.pendingComments.map((entry) => entry.entityId),
  );
  for (const raw of list) {
    const comment = mapApiComment(raw);
    thread.byId[comment.id] = comment;
  }
  if (existing) {
    for (const [id, comment] of Object.entries(existing.byId)) {
      if (pendingIds.has(id) && !thread.byId[id]) thread.byId[id] = comment;
    }
  }
  for (const comment of Object.values(thread.byId)) {
    if (comment.parentId && thread.byId[comment.parentId]) {
      const siblings = (thread.childrenByParentId[comment.parentId] ??= []);
      if (!siblings.includes(comment.id)) siblings.push(comment.id);
    } else if (!comment.parentId && !thread.rootIds.includes(comment.id)) {
      thread.rootIds.push(comment.id);
    }
  }
  const myVotes: Record<string, ForumVoteValue> = { ...current.myVotes };
  for (const raw of list) {
    const key = `comment:${raw.id}`;
    if (raw.deletedAt || raw.myVote === "none" || !raw.myVote)
      delete myVotes[key];
    else myVotes[key] = raw.myVote === "down" ? "down" : "up";
  }
  return {
    ...current,
    commentsByPost: { ...current.commentsByPost, [postId]: thread },
    myVotes,
    error: null,
  };
}

export async function fetchRemoteForum(
  api: ReturnType<typeof getMockApi>,
  roomId: string,
  sort: ForumPostSort,
): Promise<ForumPost[]> {
  const listed = await api.forum.listForumPosts({ roomId, sort, limit: 50 });
  return listed.posts.map(mapApiPost);
}

/* Forum domain types and proto-aligned limits. Pure TS, no Qwik/DOM. */

export const FORUM_POST_TITLE_LIMIT = 160;
export const FORUM_POST_BODY_BYTES_LIMIT = 10_000;
export const FORUM_COMMENT_BODY_BYTES_LIMIT = 4_000;
export const FORUM_TAGS_LIMIT = 5;
export const FORUM_TAG_CODE_POINTS_LIMIT = 24;
export const FORUM_MAX_DEPTH = 8;
export const FORUM_COMMENTS_PER_POST_LIMIT = 2_000;
export const FORUM_PAGE_LIMIT = 50;
export const FORUM_COMMENT_PAGE_LIMIT = 100;
export const FORUM_MAX_VISUAL_DEPTH = 4;
export const FORUM_REACTION_CHOICES = ["👍", "❤️", "😂", "🎉", "👀", "✅"] as const;

export type ForumPostSort = "top" | "new";
export type ForumVoteValue = "up" | "down" | "none";
export type ForumTargetType = "post" | "comment";
export type ForumPostTag = "question" | "showcase" | "bug" | "idea";

export interface ForumReaction {
  emoji: string;
  count: number;
  mine?: boolean;
}

export interface ForumPost {
  id: string;
  roomId: string;
  authorId: string;
  authorName: string;
  title: string;
  bodyMarkdown: string;
  tags: string[];
  createdAt: string;
  createdAtLabel: string;
  score: number;
  pinned: boolean;
  deletedAt: string | null;
  reactions: ForumReaction[];
  commentCount: number;
}

export interface ForumComment {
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
  deletedAt: string | null;
  reactions: ForumReaction[];
  best?: boolean;
}

export interface ForumCommentThread {
  byId: Record<string, ForumComment>;
  rootIds: string[];
  childrenByParentId: Record<string, string[]>;
  nextCursorByParent?: Record<string, string>;
}

export interface ForumPendingWrite {
  clientId: string;
  entityId: string;
  createdAt: string;
}

export interface ForumPendingVote {
  value: ForumVoteValue;
  previous: ForumVoteValue;
}

export interface ForumError {
  /** gRPC-style code, e.g. invalid_argument, failed_precondition. */
  code: "invalid_argument" | "failed_precondition" | "permission_denied" | "not_found" | "resource_exhausted";
  /** Stable machine reason, e.g. post_title_too_long / conflict. */
  reason: string;
  field?: string;
  limit?: number;
  retryable?: boolean;
  currentRevision?: number;
}

export interface ForumPostDraft {
  clientPostId: string;
  title: string;
  bodyMarkdown?: string;
  tags?: string[];
}

export interface ForumCommentDraft {
  clientCommentId: string;
  postId: string;
  parentId?: string | null;
  bodyMarkdown: string;
}

/**
 * Per-forum-room client state. Records/arrays are used instead of Map/Set so
 * the same document can be persisted as JSON and held in a Qwik store.
 */
export interface ForumState {
  roomId: string;
  sort: ForumPostSort;
  postsById: Record<string, ForumPost>;
  commentsByPost: Record<string, ForumCommentThread>;
  collapsedIds: string[];
  myVotes: Record<string, ForumVoteValue>;
  pendingPosts: ForumPendingWrite[];
  pendingComments: ForumPendingWrite[];
  pendingVotes: Record<string, ForumPendingVote>;
  error: ForumError | null;
  viewerId: string;
  viewerName: string;
  canModerate: boolean;
}

export interface ForumActionResult {
  ok: boolean;
  error?: ForumError;
  /** Server/optimistic entity id when an entity was created. */
  id?: string;
}

export function forumError(
  code: ForumError["code"],
  reason: string,
  extra: Partial<Omit<ForumError, "code" | "reason">> = {},
): ForumError {
  return { code, reason, ...extra };
}

export function forumVoteKey(targetType: ForumTargetType, targetId: string): string {
  return `${targetType}:${targetId}`;
}

/* Forum post, comment, vote, and forum RPC request/response contracts. */

import type {
  EmptyResponse,
  ForumPostSort,
  ForumTargetType,
  ForumVoteValue,
} from "./common";

export interface ForumPost {
  id: string;
  roomId: string;
  roomSeq: number;
  authorId: string;
  clientPostId: string;
  title: string;
  body: string;
  score: number;
  upvotes: number;
  downvotes: number;
  myVote: ForumVoteValue;
  commentCount: number;
  pinned: boolean;
  tags: string[];
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
}

export interface ForumComment {
  id: string;
  roomId: string;
  postId: string;
  roomSeq: number;
  authorId: string;
  clientCommentId: string;
  parentCommentId: string;
  depth: number;
  body: string;
  score: number;
  upvotes: number;
  downvotes: number;
  myVote: ForumVoteValue;
  replyCount: number;
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
}

export interface ListForumPostsRequest {
  roomId: string;
  sort?: ForumPostSort;
  cursor?: string;
  limit?: number;
}

export interface ListForumPostsResponse {
  posts: ForumPost[];
  nextCursor?: string;
}

export interface CreateForumPostRequest {
  roomId: string;
  clientPostId: string;
  title: string;
  body: string;
  tags?: string[];
}

export interface CreateForumPostResponse {
  post: ForumPost;
}

export interface DeleteForumPostRequest {
  postId: string;
  clientRequestId?: string;
}

export type DeleteForumPostResponse = EmptyResponse;

export interface UpdateForumPostRequest {
  postId: string;
  title: string;
  body: string;
  tags?: string[];
  clientRequestId?: string;
}

export interface UpdateForumPostResponse {
  post: ForumPost;
}

export interface ListForumCommentsRequest {
  postId: string;
  parentCommentId?: string;
  cursor?: string;
  limit?: number;
}

export interface ListForumCommentsResponse {
  comments: ForumComment[];
  nextCursor?: string;
}

export interface CreateForumCommentRequest {
  postId: string;
  parentCommentId?: string;
  clientCommentId: string;
  body: string;
}

export interface CreateForumCommentResponse {
  comment: ForumComment;
}

export interface DeleteForumCommentRequest {
  commentId: string;
  clientRequestId?: string;
}

export type DeleteForumCommentResponse = EmptyResponse;

export interface UpdateForumCommentRequest {
  commentId: string;
  body: string;
  clientRequestId?: string;
}

export interface UpdateForumCommentResponse {
  comment: ForumComment;
}

export interface SetForumVoteRequest {
  targetType: ForumTargetType;
  targetId: string;
  value: ForumVoteValue;
}

export interface ForumVoteResult {
  score: number;
  upvotes: number;
  downvotes: number;
  myVote: ForumVoteValue;
}

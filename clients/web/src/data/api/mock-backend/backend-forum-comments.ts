import { apiErrors, validateForumComment } from "../../../core/api/index.ts";
import type {
  CreateForumCommentRequest,
  DeleteForumCommentRequest,
  EmptyResponse,
  ForumComment,
  ForumPost,
  ForumVoteResult,
  ForumVoteValue,
  SetForumVoteRequest,
  UpdateForumCommentRequest,
} from "../../../core/api/types.ts";
import { clone, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const forumCommentMethods = {
  async createForumComment(
    req: CreateForumCommentRequest,
  ): Promise<{ comment: ForumComment }> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    const room = this.forumRoom(post.roomId, userId);
    if (post.deletedAt) throw apiErrors.notFound("Post not found");
    const bodyError = validateForumComment(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const clientCommentId = (req.clientCommentId ?? "").trim();
    if (!clientCommentId) {
      throw apiErrors.invalidArgument(
        "clientCommentId is required",
        "clientCommentId",
      );
    }
    const existing = Object.values(this.state.forumComments).find(
      (comment) =>
        comment.postId === post.id &&
        comment.clientCommentId === clientCommentId,
    );
    if (existing) return { comment: clone(existing) };
    const parentId = (req.parentCommentId ?? "").trim();
    let depth = 1;
    let parent: ForumComment | undefined;
    if (parentId) {
      parent = this.state.forumComments[parentId];
      if (!parent || parent.postId !== post.id) {
        throw apiErrors.notFound("Parent comment not found");
      }
      if (parent.deletedAt)
        throw apiErrors.notFound("Parent comment not found");
      if (parent.depth >= 8) {
        throw apiErrors.invalidArgument(
          "Comment nesting limit reached",
          "parentCommentId",
          8,
        );
      }
      depth = parent.depth + 1;
    }
    const seq = this.nextRoomSeq(room);
    const comment: ForumComment = {
      id: this.nextId("fc"),
      roomId: post.roomId,
      postId: post.id,
      roomSeq: seq,
      authorId: userId,
      clientCommentId,
      parentCommentId: parentId,
      depth,
      body: req.body ?? "",
      score: 0,
      upvotes: 0,
      downvotes: 0,
      myVote: "none",
      replyCount: 0,
      createdAt: iso(this.nowMs()),
    };
    this.state.forumComments[comment.id] = comment;
    post.commentCount += 1;
    if (parent) parent.replyCount += 1;
    this.publishRoom(room.id, {
      type: "forum_comment_created",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      comment: clone(comment),
    });
    this.persist();
    return { comment: clone(comment) };
  },

  async updateForumComment(
    req: UpdateForumCommentRequest,
  ): Promise<{ comment: ForumComment }> {
    await this.arrive();
    const userId = this.requireUserId();
    const comment = this.state.forumComments[req.commentId];
    if (!comment) throw apiErrors.notFound("Comment not found");
    this.forumRoom(comment.roomId, userId);
    if (comment.deletedAt) throw apiErrors.notFound("Comment not found");
    if (
      comment.authorId !== userId &&
      !this.canModerate(comment.roomId, userId)
    ) {
      throw apiErrors.permissionDenied(
        "Only the author or a moderator can edit",
      );
    }
    const bodyError = validateForumComment(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const body = req.body ?? "";
    if (comment.body !== body) {
      comment.body = body;
      comment.editedAt = iso(this.nowMs());
      const room = this.roomById(comment.roomId);
      const seq = this.nextRoomSeq(room);
      this.publishRoom(room.id, {
        type: "forum_comment_updated",
        roomSeq: seq,
        createdAtMs: this.nowMs(),
        comment: clone(comment),
      });
      this.persist();
    }
    return { comment: clone(comment) };
  },

  async deleteForumComment(
    req: DeleteForumCommentRequest,
  ): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const comment = this.state.forumComments[req.commentId];
    if (!comment) throw apiErrors.notFound("Comment not found");
    this.forumRoom(comment.roomId, userId);
    if (comment.deletedAt) return {};
    if (
      comment.authorId !== userId &&
      !this.canModerate(comment.roomId, userId)
    ) {
      throw apiErrors.permissionDenied(
        "Only the author or a moderator can delete",
      );
    }
    comment.deletedAt = iso(this.nowMs());
    comment.body = "";
    const post = this.state.forumPosts[comment.postId];
    if (post && post.commentCount > 0) post.commentCount -= 1;
    if (comment.parentCommentId) {
      const parent = this.state.forumComments[comment.parentCommentId];
      if (parent && parent.replyCount > 0) parent.replyCount -= 1;
    }
    const room = this.roomById(comment.roomId);
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "forum_comment_deleted",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      commentId: comment.id,
      postId: comment.postId,
      comment: clone(comment),
    });
    this.persist();
    return {};
  },

  async setForumVote(req: SetForumVoteRequest): Promise<ForumVoteResult> {
    await this.arrive();
    const userId = this.requireUserId();
    if (req.targetType !== "post" && req.targetType !== "comment") {
      throw apiErrors.invalidArgument("Target type is required", "targetType");
    }
    const value: ForumVoteValue =
      req.value === "up" || req.value === "down" || req.value === "none"
        ? req.value
        : "none";
    let target: ForumPost | ForumComment | undefined;
    if (req.targetType === "post") {
      target = this.state.forumPosts[req.targetId];
      if (!target) throw apiErrors.notFound("Post not found");
    } else {
      target = this.state.forumComments[req.targetId];
      if (!target) throw apiErrors.notFound("Comment not found");
    }
    const room = this.forumRoom(target.roomId, userId);
    if (target.deletedAt) throw apiErrors.notFound("Target not found");
    if (target.myVote === value) {
      return {
        score: target.score,
        upvotes: target.upvotes,
        downvotes: target.downvotes,
        myVote: target.myVote,
      };
    }
    if (target.myVote === "up" && target.upvotes > 0) target.upvotes -= 1;
    if (target.myVote === "down" && target.downvotes > 0) target.downvotes -= 1;
    if (value === "up") target.upvotes += 1;
    if (value === "down") target.downvotes += 1;
    target.myVote = value;
    target.score = target.upvotes - target.downvotes;
    const result: ForumVoteResult = {
      score: target.score,
      upvotes: target.upvotes,
      downvotes: target.downvotes,
      myVote: target.myVote,
    };
    const seq = this.nextRoomSeq(room);
    const vote: ForumVoteResult & {
      targetType: "post" | "comment";
      targetId: string;
    } = {
      targetType: req.targetType,
      targetId: req.targetId,
      ...result,
    };
    this.publishRoom(room.id, {
      type: "forum_vote_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      vote: clone(vote),
      ...(req.targetType === "post"
        ? { postId: req.targetId, post: clone(target as ForumPost) }
        : { commentId: req.targetId, comment: clone(target as ForumComment) }),
    });
    this.persist();
    return clone(result);
  },
} satisfies ThisType<MockBackendInternal>;

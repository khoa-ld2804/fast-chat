import {
  apiErrors,
  validateForumBody,
  validateForumTitle,
} from "../../../core/api/index.ts";
import type {
  CreateForumPostRequest,
  DeleteForumPostRequest,
  EmptyResponse,
  ForumComment,
  ForumPost,
  ForumPostSort,
  ListForumCommentsRequest,
  ListForumPostsRequest,
  Room,
  UpdateForumPostRequest,
} from "../../../core/api/types.ts";
import { clone, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const forumPostMethods = {
  /* ---------------- ForumService ---------------- */

  forumRoom(roomId: string, userId: string): Room {
    const room = this.roomForMember(roomId, userId);
    if (room.kind !== "forum") {
      throw apiErrors.invalidArgument("Room is not a forum", "roomId");
    }
    return room;
  },

  postForCaller(post: ForumPost): ForumPost {
    return post;
  },

  async listForumPosts(
    req: ListForumPostsRequest,
  ): Promise<{ posts: ForumPost[]; nextCursor?: string }> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.forumRoom(req.roomId, userId);
    const sort: ForumPostSort = req.sort === "new" ? "new" : "top";
    const posts = Object.values(this.state.forumPosts)
      .filter((post) => post.roomId === room.id)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sort === "new") return b.roomSeq - a.roomSeq;
        if (b.score !== a.score) return b.score - a.score;
        return b.roomSeq - a.roomSeq;
      })
      .map((post) => this.postForCaller(post));
    const limit = Math.min(100, Math.max(1, req.limit ?? 50));
    const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
    const page = posts.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < posts.length
        ? String(offset + page.length)
        : undefined;
    return {
      posts: clone(page),
      ...(nextCursor ? { nextCursor } : {}),
    };
  },

  async createForumPost(
    req: CreateForumPostRequest,
  ): Promise<{ post: ForumPost }> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.forumRoom(req.roomId, userId);
    const titleError = validateForumTitle(req.title ?? "");
    if (titleError) throw apiErrors.invalidArgument(titleError, "title");
    const bodyError = validateForumBody(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const clientPostId = (req.clientPostId ?? "").trim();
    if (!clientPostId)
      throw apiErrors.invalidArgument(
        "clientPostId is required",
        "clientPostId",
      );
    const existing = Object.values(this.state.forumPosts).find(
      (post) => post.roomId === room.id && post.clientPostId === clientPostId,
    );
    if (existing) return { post: clone(existing) };
    const seq = this.nextRoomSeq(room);
    const post: ForumPost = {
      id: this.nextId("fp"),
      roomId: room.id,
      roomSeq: seq,
      authorId: userId,
      clientPostId,
      title: (req.title ?? "").trim(),
      body: req.body ?? "",
      score: 0,
      upvotes: 0,
      downvotes: 0,
      myVote: "none",
      commentCount: 0,
      pinned: false,
      tags: [...(req.tags ?? [])],
      createdAt: iso(this.nowMs()),
    };
    this.state.forumPosts[post.id] = post;
    this.publishRoom(room.id, {
      type: "forum_post_created",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      post: clone(post),
    });
    this.persist();
    return { post: clone(post) };
  },

  async updateForumPost(
    req: UpdateForumPostRequest,
  ): Promise<{ post: ForumPost }> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    this.forumRoom(post.roomId, userId);
    if (post.deletedAt) throw apiErrors.notFound("Post not found");
    if (post.authorId !== userId && !this.canModerate(post.roomId, userId)) {
      throw apiErrors.permissionDenied(
        "Only the author or a moderator can edit",
      );
    }
    const titleError = validateForumTitle(req.title ?? "");
    if (titleError) throw apiErrors.invalidArgument(titleError, "title");
    const bodyError = validateForumBody(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const title = (req.title ?? "").trim();
    const body = req.body ?? "";
    if (post.title !== title || post.body !== body) {
      post.title = title;
      post.body = body;
      if (req.tags) post.tags = [...req.tags];
      post.editedAt = iso(this.nowMs());
      const room = this.roomById(post.roomId);
      const seq = this.nextRoomSeq(room);
      this.publishRoom(room.id, {
        type: "forum_post_updated",
        roomSeq: seq,
        createdAtMs: this.nowMs(),
        post: clone(post),
      });
      this.persist();
    }
    return { post: clone(post) };
  },

  async deleteForumPost(req: DeleteForumPostRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    this.forumRoom(post.roomId, userId);
    if (post.deletedAt) return {};
    if (post.authorId !== userId && !this.canModerate(post.roomId, userId)) {
      throw apiErrors.permissionDenied(
        "Only the author or a moderator can delete",
      );
    }
    post.deletedAt = iso(this.nowMs());
    post.body = "";
    post.title = "";
    const room = this.roomById(post.roomId);
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "forum_post_deleted",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      postId: post.id,
      post: clone(post),
    });
    this.persist();
    return {};
  },

  async listForumComments(
    req: ListForumCommentsRequest,
  ): Promise<{ comments: ForumComment[]; nextCursor?: string }> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    this.forumRoom(post.roomId, userId);
    const parentId = req.parentCommentId ?? "";
    const comments = Object.values(this.state.forumComments)
      .filter(
        (comment) =>
          comment.postId === post.id && comment.parentCommentId === parentId,
      )
      .sort((a, b) => a.roomSeq - b.roomSeq);
    const limit = Math.min(100, Math.max(1, req.limit ?? 100));
    const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
    const page = comments.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < comments.length
        ? String(offset + page.length)
        : undefined;
    return {
      comments: clone(page),
      ...(nextCursor ? { nextCursor } : {}),
    };
  },
} satisfies ThisType<MockBackendInternal>;

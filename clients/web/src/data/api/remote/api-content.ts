import { ForumPostSort } from "../../../gen/chat/v1/chat_pb";
import { ChatApiError } from "../../../core/api/errors";
import type { ChatApi, ForumVoteResult } from "../../../core/api/types";
import {
  mapAttachment,
  mapDocument,
  mapForumComment,
  mapForumPost,
} from "./chat-mappers";
import { rpc } from "./errors";
import {
  isoOr,
  parseBigInt,
  targetType,
  voteValue,
  voteValueToProto,
} from "./proto";
import { clients } from "./transport";

/* ---------------------- forum + documents + uploads ----------------------- */

export function createRemoteForumApi(): ChatApi["forum"] {
  return {
    async listForumPosts(req) {
      const sort =
        req.sort === "new"
          ? ForumPostSort.NEW
          : req.sort === "top"
            ? ForumPostSort.TOP
            : ForumPostSort.TOP;
      const res = await rpc(() =>
        clients().forum.listForumPosts({
          roomId: req.roomId,
          sort,
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        posts: res.posts.map(mapForumPost),
        nextCursor: res.nextCursor || undefined,
      };
    },
    async createForumPost(req) {
      const res = await rpc(() =>
        clients().forum.createForumPost({
          roomId: req.roomId,
          clientPostId: req.clientPostId,
          title: req.title,
          body: req.body,
          tags: req.tags ?? [],
        }),
      );
      return { post: mapForumPost(res) };
    },
    async updateForumPost(req) {
      void req;
      throw new ChatApiError(
        "not_implemented",
        "Editing posts is not available on the server yet",
      );
    },
    async deleteForumPost(req) {
      await rpc(() =>
        clients().forum.deleteForumPost({
          postId: req.postId,
          clientRequestId: req.clientRequestId ?? "",
        }),
      );
      return {};
    },
    async listForumComments(req) {
      const res = await rpc(() =>
        clients().forum.listForumComments({
          postId: req.postId,
          parentCommentId: req.parentCommentId ?? "",
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        comments: res.comments.map(mapForumComment),
        nextCursor: res.nextCursor || undefined,
      };
    },
    async createForumComment(req) {
      const res = await rpc(() =>
        clients().forum.createForumComment({
          postId: req.postId,
          parentCommentId: req.parentCommentId ?? "",
          clientCommentId: req.clientCommentId,
          body: req.body,
        }),
      );
      return { comment: mapForumComment(res) };
    },
    async updateForumComment(req) {
      void req;
      throw new ChatApiError(
        "not_implemented",
        "Editing comments is not available on the server yet",
      );
    },
    async deleteForumComment(req) {
      await rpc(() =>
        clients().forum.deleteForumComment({
          commentId: req.commentId,
          clientRequestId: req.clientRequestId ?? "",
        }),
      );
      return {};
    },
    async setForumVote(req) {
      const res = await rpc(() =>
        clients().forum.setForumVote({
          targetType: targetType(req.targetType),
          targetId: req.targetId,
          value: voteValueToProto(req.value),
        }),
      );
      return {
        score: parseBigInt(res.score),
        upvotes: res.upvotes,
        downvotes: res.downvotes,
        myVote: voteValue(res.myVote),
      } satisfies ForumVoteResult;
    },
  };
}

export function createRemoteDocumentsApi(): ChatApi["documents"] {
  return {
    async getDocument(req) {
      const res = await rpc(() =>
        clients().docs.getDocument({ roomId: req.roomId }),
      );
      return { document: mapDocument(res.document!) };
    },
    async updateDocument(req) {
      const res = await rpc(() =>
        clients().docs.updateDocument({
          roomId: req.roomId,
          baseRevision: BigInt(req.baseRevision),
          title: req.title,
          bodyMarkdown: req.bodyMarkdown,
        }),
      );
      return { document: mapDocument(res.document!) };
    },
  };
}

export function createRemoteAttachmentsApi(): ChatApi["attachments"] {
  return {
    async createUpload(req) {
      const res = await rpc(() =>
        clients().attachments.createUpload({
          filename: req.filename,
          contentType: req.contentType,
          size: BigInt(req.size),
          roomId: req.roomId ?? "",
        }),
      );
      return {
        attachmentId: res.attachmentId,
        uploadUrl: res.uploadUrl,
        method: res.method || "PUT",
        headers: (res.headers ?? {}) as Record<string, string>,
        expiresAt: isoOr(res.expiresAt),
      };
    },
    async completeUpload(req) {
      const res = await rpc(() =>
        clients().attachments.completeUpload({
          attachmentId: req.attachmentId,
        }),
      );
      return mapAttachment(res);
    },
  };
}

/* Mock Projects domain: task comments list/create/update/delete and mention notifications. */
import type {
  CreateTaskCommentRequest,
  DeleteTaskCommentRequest,
  ListTaskCommentsRequest,
  ListTaskCommentsResponse,
  TaskComment,
  UpdateTaskCommentRequest,
} from "../../../core/projects/types.ts";
import { COMMENT_BODY_MAX_BYTES } from "../../../core/projects/types.ts";
import {
  validateCommentBody,
  validateCommentMentionHandles,
} from "../../../core/projects/validation.ts";
import { sortComments } from "../../../core/projects/events.ts";
import {
  clampLimit,
  clone,
  invalid,
  notFound,
  parseCursorOffset,
  pmError,
} from "./helpers.ts";
import { ChecklistDomain } from "./checklist.ts";

export abstract class CommentsDomain extends ChecklistDomain {
  listTaskComments(req: ListTaskCommentsRequest): ListTaskCommentsResponse {
    const userId = this.caller();
    const ctx = this.taskContext(req.taskId, userId);
    const limit = clampLimit(req.limit, 50, 200);
    const offset = parseCursorOffset(req.cursor);
    const all = sortComments(
      Object.values(this.state.comments).filter(
        (c) => c.taskId === ctx.task.id,
      ),
    );
    const page = all.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < all.length
        ? `o:${offset + page.length}`
        : undefined;
    return {
      comments: page.map((c) => this.commentView(c)),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  private commentView(comment: TaskComment): TaskComment {
    const author = this.host.getUser(comment.authorId);
    return {
      ...clone(comment),
      ...(author
        ? { authorName: author.displayName, authorHandle: author.handle }
        : {}),
    };
  }

  createTaskComment(req: CreateTaskCommentRequest): TaskComment {
    const userId = this.caller();
    return this.idem("createTaskComment", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.comment) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to comment",
          {
            code: "permission_denied",
          },
        );
      }
      const err = validateCommentBody(req.bodyMarkdown);
      if (err)
        throw invalid(
          "invalid_comment_body",
          err,
          "bodyMarkdown",
          COMMENT_BODY_MAX_BYTES,
        );
      if (req.clientCommentId) {
        const existing = Object.values(this.state.comments).find(
          (c) =>
            c.taskId === task.id &&
            c.authorId === userId &&
            c.clientCommentId === req.clientCommentId,
        );
        if (existing) return this.commentView(existing);
      }
      const now = this.iso();
      const comment: TaskComment = {
        id: this.id("cmt"),
        taskId: task.id,
        authorId: userId,
        bodyMarkdown: req.bodyMarkdown,
        clientCommentId: req.clientCommentId,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.comments[comment.id] = comment;
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      if (!extra.watchers.includes(userId)) extra.watchers.push(userId);
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "comment_created", {
        comment: this.commentView(comment),
      });
      // Notifications: watchers (COMMENTED) and mentioned handles (MENTIONED).
      const watchers = extra.watchers.filter((id) => id !== userId);
      this.notify(project, "commented", watchers, userId, task.id, comment.id);
      const mentioned: string[] = [];
      for (const handle of validateCommentMentionHandles(req.bodyMarkdown)) {
        const user = this.host.userByHandle(handle);
        if (user) mentioned.push(user.id);
      }
      this.notify(project, "mentioned", mentioned, userId, task.id, comment.id);
      this.commit();
      return this.commentView(comment);
    });
  }

  private commentContext(commentId: string, userId: string) {
    const comment = this.state.comments[commentId];
    if (!comment) throw notFound("comment_not_found", "Comment not found");
    const ctx = this.taskContext(comment.taskId, userId);
    return { comment, ...ctx };
  }

  updateTaskComment(req: UpdateTaskCommentRequest): TaskComment {
    const userId = this.caller();
    return this.idem("updateTaskComment", req.clientRequestId, () => {
      const { comment, task, project, perms } = this.commentContext(
        req.commentId,
        userId,
      );
      if (comment.deletedAt)
        throw pmError("comment_deleted", "Comment was deleted");
      if (comment.authorId !== userId) {
        throw pmError(
          "not_comment_author",
          "Only the author can edit this comment",
          {
            code: "permission_denied",
          },
        );
      }
      if (!perms.comment) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to comment",
          {
            code: "permission_denied",
          },
        );
      }
      if (req.baseVersion !== comment.version) {
        throw pmError("version_conflict", "Comment changed on another device", {
          code: "failed_precondition",
          currentRevision: comment.version,
        });
      }
      const err = validateCommentBody(req.bodyMarkdown);
      if (err)
        throw invalid(
          "invalid_comment_body",
          err,
          "bodyMarkdown",
          COMMENT_BODY_MAX_BYTES,
        );
      comment.bodyMarkdown = req.bodyMarkdown;
      comment.editedAt = this.iso();
      comment.updatedAt = comment.editedAt;
      comment.version += 1;
      project.version += 1;
      project.updatedAt = comment.updatedAt;
      this.emit(project, "comment_updated", {
        comment: this.commentView(comment),
      });
      void task;
      this.commit();
      return this.commentView(comment);
    });
  }

  deleteTaskComment(req: DeleteTaskCommentRequest): TaskComment {
    const userId = this.caller();
    return this.idem("deleteTaskComment", req.clientRequestId, () => {
      const { comment, project, perms } = this.commentContext(
        req.commentId,
        userId,
      );
      const isAuthor = comment.authorId === userId;
      if (!isAuthor && !perms.moderateComments) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to delete this comment",
          {
            code: "permission_denied",
          },
        );
      }
      if (comment.deletedAt) return this.commentView(comment);
      if (req.baseVersion !== comment.version) {
        throw pmError("version_conflict", "Comment changed on another device", {
          code: "failed_precondition",
          currentRevision: comment.version,
        });
      }
      comment.deletedAt = this.iso();
      comment.updatedAt = comment.deletedAt;
      comment.bodyMarkdown = "";
      comment.version += 1;
      project.version += 1;
      project.updatedAt = comment.deletedAt;
      this.emit(project, "comment_deleted", {
        comment: this.commentView(comment),
      });
      this.commit();
      return this.commentView(comment);
    });
  }
}

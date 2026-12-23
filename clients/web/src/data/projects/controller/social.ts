/* Projects controller domain: task links/attachments, task-from-message, refs, My Tasks, notifications, and search. */
import type {
  AddTaskLinkRequest,
  BindTaskAttachmentRequest,
  ResolveTaskRefsResponse,
  TaskComment,
  TaskLink,
  TaskSummary,
  TaskVersionedResponse,
} from "../../../core/projects/types.ts";
import type { ActionResult } from "./state.ts";
import { TasksDomain } from "./tasks.ts";

export abstract class SocialDomain extends TasksDomain {
  /* ---------------- comments ---------------- */

  async createComment(
    taskId: string,
    bodyMarkdown: string,
    clientCommentId?: string,
  ): Promise<ActionResult<TaskComment>> {
    try {
      const comment = await this.api.projects.createTaskComment({
        taskId,
        bodyMarkdown,
        clientRequestId: this.nextRequestId("cmt"),
        ...(clientCommentId ? { clientCommentId } : {}),
      });
      this.mergeCommentLocal(comment);
      return { ok: true, data: comment };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateComment(
    commentId: string,
    bodyMarkdown: string,
    baseVersion?: number,
  ): Promise<ActionResult<TaskComment>> {
    const current = this.state.comments.find((c) => c.id === commentId);
    const version = baseVersion ?? current?.version;
    if (version === undefined)
      return this.fail({
        reason: "comment_not_found",
        message: "Comment not loaded",
      });
    try {
      const comment = await this.api.projects.updateTaskComment({
        commentId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("cmt"),
        bodyMarkdown,
      });
      this.mergeCommentLocal(comment);
      return { ok: true, data: comment };
    } catch (error) {
      return this.fail(error, "comment", commentId, version);
    }
  }

  async deleteComment(
    commentId: string,
    baseVersion?: number,
  ): Promise<ActionResult<TaskComment>> {
    const current = this.state.comments.find((c) => c.id === commentId);
    const version = baseVersion ?? current?.version;
    if (version === undefined)
      return this.fail({
        reason: "comment_not_found",
        message: "Comment not loaded",
      });
    try {
      const comment = await this.api.projects.deleteTaskComment({
        commentId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("cmt"),
      });
      this.mergeCommentLocal(comment);
      return { ok: true, data: comment };
    } catch (error) {
      return this.fail(error, "comment", commentId, version);
    }
  }

  /* ---------------- links & attachments ---------------- */

  async addTaskLink(
    input: Omit<AddTaskLinkRequest, "clientRequestId">,
  ): Promise<ActionResult<TaskLink>> {
    try {
      const { taskVersion, ...link } = await this.api.projects.addTaskLink({
        ...input,
        clientRequestId: this.nextRequestId("lnk"),
      });
      const detail = this.state.selectedTask;
      if (detail && detail.id === input.taskId) {
        this.set({
          selectedTask: { ...detail, links: [...detail.links, link] },
        });
      }
      this.applyTaskVersion(input.taskId, taskVersion);
      return { ok: true, data: link };
    } catch (error) {
      return this.fail(error);
    }
  }

  async removeTaskLink(
    linkId: string,
  ): Promise<ActionResult<TaskVersionedResponse>> {
    try {
      const data = await this.api.projects.removeTaskLink({
        linkId,
        clientRequestId: this.nextRequestId("lnk"),
      });
      const detail = this.state.selectedTask;
      if (detail) {
        this.set({
          selectedTask: {
            ...detail,
            links: detail.links.filter((l) => l.id !== linkId),
          },
        });
        this.applyTaskVersion(detail.id, data.taskVersion);
      }
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }

  async bindAttachment(
    input: Omit<BindTaskAttachmentRequest, "clientRequestId">,
  ): Promise<
    ActionResult<import("../../../core/projects/types.ts").TaskAttachment>
  > {
    try {
      const stored = await this.api.projects.bindTaskAttachment({
        ...input,
        clientRequestId: this.nextRequestId("att"),
      });
      const { taskVersion, ...attachment } = stored;
      const detail = this.state.selectedTask;
      if (detail && detail.id === input.taskId) {
        this.set({
          selectedTask: {
            ...detail,
            attachments: [...detail.attachments, attachment],
          },
        });
      }
      this.applyTaskVersion(input.taskId, taskVersion);
      return { ok: true, data: attachment };
    } catch (error) {
      return this.fail(error);
    }
  }

  async unbindAttachment(
    taskId: string,
    attachmentId: string,
  ): Promise<ActionResult<TaskVersionedResponse>> {
    try {
      const data = await this.api.projects.unbindTaskAttachment({
        taskId,
        attachmentId,
        clientRequestId: this.nextRequestId("att"),
      });
      const detail = this.state.selectedTask;
      if (detail && detail.id === taskId) {
        this.set({
          selectedTask: {
            ...detail,
            attachments: detail.attachments.filter(
              (a) => a.attachmentId !== attachmentId,
            ),
          },
        });
      }
      this.applyTaskVersion(taskId, data.taskVersion);
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }

  async createTaskFromMessage(
    messageId: string,
    projectId?: string,
    sectionId?: string,
  ): Promise<ActionResult<TaskSummary>> {
    const targetProject = projectId ?? this.state.activeProjectId;
    if (!targetProject)
      return this.fail({ reason: "not_found", message: "No project selected" });
    try {
      const task = await this.api.projects.createTaskFromMessage({
        messageId,
        projectId: targetProject,
        ...(sectionId ? { sectionId } : {}),
        clientRequestId: this.nextRequestId("tsk"),
      });
      if (targetProject === this.state.activeProjectId) {
        this.addTaskLocal(task, this.state.view?.labels ?? []);
      }
      return { ok: true, data: task };
    } catch (error) {
      return this.fail(error);
    }
  }

  async resolveTaskRefs(
    taskIds: string[],
  ): Promise<ActionResult<ResolveTaskRefsResponse>> {
    try {
      const data = await this.api.projects.resolveTaskRefs({ taskIds });
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }
}

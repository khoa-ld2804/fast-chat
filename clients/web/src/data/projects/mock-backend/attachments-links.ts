/* Mock Projects domain: task attachments bind/unbind, task links add/remove, task-from-message, and ref resolution. */
import type {
  AddTaskLinkRequest,
  BindTaskAttachmentRequest,
  CreateTaskFromMessageRequest,
  Project,
  RemoveTaskLinkRequest,
  ResolveTaskRefsRequest,
  ResolveTaskRefsResponse,
  Task,
  TaskAttachment,
  TaskLink,
  TaskVersionedResponse,
  UnbindTaskAttachmentRequest,
} from "../../../core/projects/types.ts";
import {
  TASK_ATTACHMENTS_MAX,
  TASK_LINKS_MAX,
  TASK_REFS_MAX,
} from "../../../core/projects/types.ts";
import { validateExternalUrl } from "../../../core/projects/validation.ts";
import { invalid, notFound, pmError, requireRequestId } from "./helpers.ts";
import { CommentsDomain } from "./comments.ts";

export abstract class AttachmentsLinksDomain extends CommentsDomain {
  bindTaskAttachment(req: BindTaskAttachmentRequest): TaskAttachment {
    const userId = this.caller();
    return this.idem("bindTaskAttachment", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      const info = this.host.getAttachment(req.attachmentId);
      if (!info) throw notFound("attachment_not_found", "Attachment not found");
      if (info.ownerId !== userId)
        throw notFound("attachment_not_found", "Attachment not found");
      if (info.status !== "ready") {
        throw pmError("attachment_not_ready", "Attachment is not ready", {
          field: "attachmentId",
        });
      }
      const boundTask = this.state.attachmentBindings[req.attachmentId];
      if (boundTask && boundTask !== task.id) {
        throw pmError(
          "attachment_already_bound",
          "Attachment is bound to another task",
        );
      }
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      if (!extra.attachmentIds.includes(req.attachmentId)) {
        if (extra.attachmentIds.length >= TASK_ATTACHMENTS_MAX) {
          throw pmError(
            "attachment_limit_reached",
            "Attachment limit reached",
            {
              limit: TASK_ATTACHMENTS_MAX,
            },
          );
        }
        extra.attachmentIds.push(req.attachmentId);
        this.state.attachmentBindings[req.attachmentId] = task.id;
        this.bumpTaskForDetail(task, project, userId);
        this.commit();
      }
      return {
        id: `${req.attachmentId}:${task.id}`,
        taskId: task.id,
        attachmentId: req.attachmentId,
        filename: info.filename,
        mimeType: info.contentType,
        sizeBytes: info.size,
        url: info.downloadUrl,
        addedBy: info.ownerId,
        createdAt: this.iso(),
        createdBy: info.ownerId,
        taskVersion: task.version,
      };
    });
  }

  unbindTaskAttachment(
    req: UnbindTaskAttachmentRequest,
  ): TaskVersionedResponse {
    const userId = this.caller();
    return this.idem("unbindTaskAttachment", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      const extra = this.state.extras[task.id];
      if (!extra || !extra.attachmentIds.includes(req.attachmentId)) {
        throw notFound("attachment_not_found", "Attachment not found");
      }
      extra.attachmentIds = extra.attachmentIds.filter(
        (id) => id !== req.attachmentId,
      );
      if (this.state.attachmentBindings[req.attachmentId] === task.id) {
        delete this.state.attachmentBindings[req.attachmentId];
      }
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return { taskVersion: task.version };
    });
  }

  addTaskLink(req: AddTaskLinkRequest): TaskLink {
    const userId = this.caller();
    return this.idem("addTaskLink", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      const validKinds = [
        "message",
        "room",
        "document_room",
        "forum_post",
        "external_url",
      ];
      if (!validKinds.includes(req.kind)) {
        throw invalid("invalid_link_kind", "Invalid link kind", "kind");
      }
      let refId: string | undefined;
      let url: string | undefined;
      if (req.kind === "external_url") {
        const err = validateExternalUrl(req.url ?? "");
        if (err) throw invalid("invalid_link_url", err, "url", 2048);
        url = req.url;
      } else {
        if (!req.refId || !req.refId.trim()) {
          throw notFound("link_target_not_found", "Link target not found");
        }
        if (req.url)
          throw invalid(
            "invalid_link_url",
            "URL is only allowed for external links",
            "url",
          );
        refId = req.refId.trim();
      }
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      if (extra.links.length >= TASK_LINKS_MAX) {
        throw pmError("link_limit_reached", "Link limit reached", {
          limit: TASK_LINKS_MAX,
        });
      }
      if (
        req.kind !== "external_url" &&
        extra.links.some((l) => l.kind === req.kind && l.refId === refId)
      ) {
        throw pmError("link_exists", "Task is already linked to that item");
      }
      const link: TaskLink = {
        id: this.id("lnk"),
        taskId: task.id,
        kind: req.kind,
        ...(refId ? { refId } : {}),
        ...(url ? { url } : {}),
        accessible: true,
        createdBy: userId,
        createdAt: this.iso(),
      };
      extra.links.push(link);
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return {
        ...this.resolveLinks([link], userId)[0],
        taskVersion: task.version,
      };
    });
  }

  removeTaskLink(req: RemoveTaskLinkRequest): TaskVersionedResponse {
    const userId = this.caller();
    return this.idem("removeTaskLink", req.clientRequestId, () => {
      let found: { task: Task; project: Project } | null = null;
      for (const task of Object.values(this.state.tasks)) {
        const extra = this.state.extras[task.id];
        if (!extra?.links.some((l) => l.id === req.linkId)) continue;
        found = {
          task,
          project: this.projectAccess(task.projectId, userId).project,
        };
        break;
      }
      if (!found) throw notFound("link_not_found", "Link not found");
      const perms = this.projectAccess(found.project.id, userId).perms;
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      const extra = this.state.extras[found.task.id];
      extra.links = extra.links.filter((l) => l.id !== req.linkId);
      this.bumpTaskForDetail(found.task, found.project, userId);
      this.commit();
      return { taskVersion: found.task.version };
    });
  }

  /* ================= chat-native & sync ================= */

  createTaskFromMessage(req: CreateTaskFromMessageRequest): Task {
    const userId = this.caller();
    return this.idem("createTaskFromMessage", req.clientRequestId, () => {
      const { project } = this.requirePerm(req.projectId, userId, "editTasks");
      const source = this.host.resolveMessageSource(req.messageId, userId);
      if (!source) throw notFound("message_not_found", "Message not found");
      const rawTitle =
        source.text.trim().split(/\r?\n/)[0]?.trim() ||
        source.filename ||
        "Task from message";
      const title = Array.from(rawTitle).slice(0, 120).join("");
      const sectionId =
        req.sectionId && req.sectionId.trim() !== ""
          ? req.sectionId
          : (this.sortedSections(project.id).find((s) => s.kind === "todo")
              ?.id ?? "");
      const task = this.createTask({
        clientRequestId: `${requireRequestId(req.clientRequestId)}_t`.slice(
          0,
          64,
        ),
        clientTaskId: req.clientTaskId,
        projectId: project.id,
        sectionId,
        title,
        descriptionMarkdown: "",
      });
      const link: TaskLink = {
        id: this.id("lnk"),
        taskId: task.id,
        kind: "message",
        refId: req.messageId,
        accessible: true,
        createdBy: userId,
        createdAt: this.iso(),
      };
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      extra.links.push(link);
      const stored = this.state.tasks[task.id];
      this.bumpTaskForDetail(stored, this.state.projects[project.id], userId);
      this.commit();
      return this.taskView(stored, userId);
    });
  }

  resolveTaskRefs(req: ResolveTaskRefsRequest): ResolveTaskRefsResponse {
    const userId = this.caller();
    const ids = [...new Set(req.taskIds ?? [])];
    if (ids.length === 0)
      throw invalid(
        "invalid_task_ids",
        "At least one task id is required",
        "taskIds",
      );
    if (ids.length > TASK_REFS_MAX) {
      throw invalid(
        "invalid_task_ids",
        `At most ${TASK_REFS_MAX} task refs`,
        "taskIds",
        TASK_REFS_MAX,
      );
    }
    const results = ids.map((taskId) => {
      const task = this.state.tasks[taskId];
      if (!task || task.deletedAt) return { taskId, accessible: false };
      try {
        const access = this.projectAccess(task.projectId, userId);
        void access;
      } catch {
        return { taskId, accessible: false };
      }
      const view = this.taskView(task, userId);
      return {
        taskId,
        accessible: true,
        task: view,
        projectId: view.projectId,
        projectKey: view.projectKey,
        number: view.number,
        taskRef: view.taskRef,
        title: view.title,
        completed: !!view.completedAt,
        assigneeId: view.assigneeId,
        dueDate: view.dueDate,
        priority: view.priority,
      };
    });
    return { results };
  }
}

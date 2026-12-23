import type { ProjectApi } from "../../../core/api/types";
import { rpc } from "./errors";
import { parseBigInt } from "./proto";
import {
  taskLinkKindToProto,
  taskPriorityToProto,
  taskSortToProto,
  taskStatusFilterToProto,
} from "./project-enums";
import {
  mapChecklistItem,
  mapNotification,
  mapProjectEvent,
  mapProjectSnapshot,
  mapTask,
  mapTaskAttachment,
  mapTaskComment,
  mapTaskDetail,
  mapTaskLink,
  optionalTimestamp,
} from "./project-mappers";
import { clients } from "./transport";

export function createRemoteProjectTasksApi(): Pick<
  ProjectApi,
  | "createTask"
  | "getTask"
  | "listTasks"
  | "listMyTasks"
  | "updateTask"
  | "moveTask"
  | "deleteTask"
  | "toggleTaskWatch"
  | "addChecklistItem"
  | "updateChecklistItem"
  | "deleteChecklistItem"
  | "listTaskComments"
  | "createTaskComment"
  | "updateTaskComment"
  | "deleteTaskComment"
  | "bindTaskAttachment"
  | "unbindTaskAttachment"
  | "addTaskLink"
  | "removeTaskLink"
  | "createTaskFromMessage"
  | "resolveTaskRefs"
  | "syncProject"
  | "listNotifications"
  | "markNotificationsRead"
> {
  return {
    async createTask(req) {
      const res = await rpc(() =>
        clients().projects.createTask({
          clientRequestId: req.clientRequestId,
          clientTaskId: req.clientTaskId ?? "",
          projectId: req.projectId,
          sectionId: req.sectionId ?? "",
          title: req.title,
          descriptionMarkdown: req.descriptionMarkdown ?? "",
          assigneeId: req.assigneeId ?? "",
          priority: taskPriorityToProto(req.priority),
          dueDate: req.dueDate ?? "",
          labelIds: req.labelIds ?? [],
        }),
      );
      return mapTask(res);
    },
    async getTask(req) {
      const res = await rpc(() =>
        clients().projects.getTask({ taskId: req.taskId }),
      );
      return mapTaskDetail(res);
    },
    async listTasks(req) {
      const res = await rpc(() =>
        clients().projects.listTasks({
          projectId: req.projectId,
          sectionId: req.sectionId ?? "",
          assigneeId: req.assigneeId ?? "",
          labelId: req.labelId ?? "",
          ...(req.priority !== undefined
            ? { priority: taskPriorityToProto(req.priority) }
            : {}),
          status: taskStatusFilterToProto(req.status),
          dueBefore: req.dueBefore ?? "",
          dueAfter: req.dueAfter ?? "",
          sort: taskSortToProto(req.sort),
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        tasks: res.tasks.map(mapTask),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async listMyTasks(req) {
      const res = await rpc(() =>
        clients().projects.listMyTasks({
          workspaceId: req.workspaceId ?? "",
          status: taskStatusFilterToProto(req.status),
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        tasks: res.tasks.map(mapTask),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async updateTask(req) {
      const res = await rpc(() =>
        clients().projects.updateTask({
          taskId: req.taskId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.title !== undefined ? { title: req.title } : {}),
          ...(req.descriptionMarkdown !== undefined
            ? { descriptionMarkdown: req.descriptionMarkdown }
            : {}),
          ...(req.assigneeId !== undefined && req.assigneeId !== null
            ? { assigneeId: req.assigneeId }
            : {}),
          clearAssignee: req.clearAssignee ?? req.assigneeId === null,
          ...(req.priority !== undefined
            ? { priority: taskPriorityToProto(req.priority) }
            : {}),
          ...(req.dueDate !== undefined && req.dueDate !== null
            ? { dueDate: req.dueDate }
            : {}),
          clearDueDate: req.clearDueDate ?? req.dueDate === null,
          labelIds: req.labelIds ?? [],
          clearLabels: req.clearLabels ?? false,
        }),
      );
      return mapTask(res);
    },
    async moveTask(req) {
      const res = await rpc(() =>
        clients().projects.moveTask({
          taskId: req.taskId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          targetSectionId: req.targetSectionId,
          afterTaskId: req.afterTaskId ?? "",
        }),
      );
      return mapTask(res);
    },
    async deleteTask(req) {
      await rpc(() =>
        clients().projects.deleteTask({
          taskId: req.taskId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return {};
    },
    async toggleTaskWatch(req) {
      const res = await rpc(() =>
        clients().projects.toggleTaskWatch({
          taskId: req.taskId,
          watching: req.watching,
          clientRequestId: req.clientRequestId,
        }),
      );
      return { taskId: res.taskId, watching: res.watching };
    },
    async addChecklistItem(req) {
      const res = await rpc(() =>
        clients().projects.addChecklistItem({
          taskId: req.taskId,
          text: req.text,
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapChecklistItem(res);
    },
    async updateChecklistItem(req) {
      const res = await rpc(() =>
        clients().projects.updateChecklistItem({
          itemId: req.itemId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.text !== undefined ? { text: req.text } : {}),
          ...(req.done !== undefined ? { done: req.done } : {}),
        }),
      );
      return mapChecklistItem(res);
    },
    async deleteChecklistItem(req) {
      const res = await rpc(() =>
        clients().projects.deleteChecklistItem({
          itemId: req.itemId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      const taskVersion = parseBigInt(res.taskVersion);
      return taskVersion > 0 ? { taskVersion } : {};
    },
    async listTaskComments(req) {
      const res = await rpc(() =>
        clients().projects.listTaskComments({
          taskId: req.taskId,
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        comments: res.comments.map(mapTaskComment),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async createTaskComment(req) {
      const res = await rpc(() =>
        clients().projects.createTaskComment({
          taskId: req.taskId,
          bodyMarkdown: req.bodyMarkdown,
          clientCommentId: req.clientCommentId ?? "",
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskComment(res);
    },
    async updateTaskComment(req) {
      const res = await rpc(() =>
        clients().projects.updateTaskComment({
          commentId: req.commentId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          bodyMarkdown: req.bodyMarkdown,
        }),
      );
      return mapTaskComment(res);
    },
    async deleteTaskComment(req) {
      const res = await rpc(() =>
        clients().projects.deleteTaskComment({
          commentId: req.commentId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskComment(res);
    },
    async bindTaskAttachment(req) {
      const res = await rpc(() =>
        clients().projects.bindTaskAttachment({
          taskId: req.taskId,
          attachmentId: req.attachmentId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskAttachment(res);
    },
    async unbindTaskAttachment(req) {
      const res = await rpc(() =>
        clients().projects.unbindTaskAttachment({
          taskId: req.taskId,
          attachmentId: req.attachmentId,
          clientRequestId: req.clientRequestId,
        }),
      );
      const taskVersion = parseBigInt(res.taskVersion);
      return taskVersion > 0 ? { taskVersion } : {};
    },
    async addTaskLink(req) {
      const res = await rpc(() =>
        clients().projects.addTaskLink({
          taskId: req.taskId,
          kind: taskLinkKindToProto(req.kind),
          refId: req.refId ?? "",
          url: req.url ?? "",
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskLink(res);
    },
    async removeTaskLink(req) {
      const res = await rpc(() =>
        clients().projects.removeTaskLink({
          linkId: req.linkId,
          clientRequestId: req.clientRequestId,
        }),
      );
      const taskVersion = parseBigInt(res.taskVersion);
      return taskVersion > 0 ? { taskVersion } : {};
    },
    async createTaskFromMessage(req) {
      const res = await rpc(() =>
        clients().projects.createTaskFromMessage({
          messageId: req.messageId,
          projectId: req.projectId,
          sectionId: req.sectionId ?? "",
          clientRequestId: req.clientRequestId,
          clientTaskId: req.clientTaskId ?? "",
        }),
      );
      return mapTask(res);
    },
    async resolveTaskRefs(req) {
      const res = await rpc(() =>
        clients().projects.resolveTaskRefs({ taskIds: req.taskIds }),
      );
      return {
        results: res.results.map((r) => {
          const task = r.task ? mapTask(r.task) : undefined;
          return {
            taskId: r.taskId,
            accessible: r.accessible,
            ...(task
              ? {
                  task,
                  projectId: task.projectId,
                  projectKey: task.projectKey,
                  number: task.number,
                  taskRef: task.taskRef,
                  title: task.title,
                  completed: !!task.completedAt,
                  assigneeId: task.assigneeId,
                  dueDate: task.dueDate,
                  priority: task.priority,
                }
              : {}),
          };
        }),
      };
    },
    async syncProject(req) {
      const res = await rpc(() =>
        clients().projects.syncProject({
          projectId: req.projectId,
          afterSeq: BigInt(req.afterSeq),
          limit: req.limit ?? 0,
        }),
      );
      const snapshot = res.snapshot
        ? mapProjectSnapshot(res.snapshot)
        : undefined;
      return {
        events: res.events.map(mapProjectEvent),
        nextSeq: parseBigInt(res.nextSeq),
        hasMore: res.hasMore,
        fullSnapshot: res.fullSnapshot,
        ...(snapshot?.project
          ? {
              snapshot: {
                project: snapshot.project,
                sections: snapshot.sections,
                labels: snapshot.labels,
              },
            }
          : {}),
      };
    },
    async listNotifications(req) {
      const res = await rpc(() =>
        clients().projects.listNotifications({
          workspaceId: req.workspaceId ?? "",
          unreadOnly: req.unreadOnly ?? false,
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        notifications: res.notifications.map(mapNotification),
        unreadCount: res.unreadCount,
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async markNotificationsRead(req) {
      const through = optionalTimestamp(req.throughCreatedAt);
      const res = await rpc(() =>
        clients().projects.markNotificationsRead({
          ids: req.ids ?? [],
          all: req.all ?? false,
          ...(through ? { throughCreatedAt: through } : {}),
        }),
      );
      return { unreadCount: res.unreadCount };
    },
  };
}

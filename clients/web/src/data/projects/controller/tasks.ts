/* Projects controller domain: task CRUD/move/select, comments paging/watch, checklist, and comment/link/attachment mutations. */
import { toProjectError } from "../../../core/projects/version.ts";
import { mergeCommentPages } from "../../../core/projects/events.ts";
import type {
  AddChecklistItemRequest,
  ChecklistItem,
  CreateTaskRequest,
  TaskComment,
  TaskDetail,
  TaskSummary,
  TaskVersionedResponse,
  UpdateTaskRequest,
} from "../../../core/projects/types.ts";
import type { ActionResult } from "./state.ts";
import { StructureDomain } from "./structure.ts";

export abstract class TasksDomain extends StructureDomain {
  /* ---------------- tasks ---------------- */

  async createTask(
    input: Omit<CreateTaskRequest, "clientRequestId">,
  ): Promise<ActionResult<TaskSummary>> {
    try {
      const task = await this.api.projects.createTask({
        ...input,
        clientRequestId: this.nextRequestId("tsk"),
      });
      const view = this.state.view;
      this.addTaskLocal(task, view?.labels ?? []);
      return {
        ok: true,
        data: this.state.tasks.find((t) => t.id === task.id) ?? task,
      };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateTask(
    taskId: string,
    patch: Omit<
      UpdateTaskRequest,
      "taskId" | "baseVersion" | "clientRequestId"
    >,
    baseVersion?: number,
  ): Promise<ActionResult<TaskSummary>> {
    const current =
      this.state.selectedTask?.id === taskId
        ? this.state.selectedTask
        : this.state.tasks.find((t) => t.id === taskId);
    const version = baseVersion ?? current?.version;
    if (version === undefined)
      return this.fail({
        reason: "task_not_found",
        message: "Task not loaded",
      });
    try {
      const task = await this.api.projects.updateTask({
        taskId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("tsk"),
        ...patch,
      });
      this.mergeTaskLocal(task);
      return {
        ok: true,
        data: this.state.tasks.find((t) => t.id === taskId) ?? task,
      };
    } catch (error) {
      const result = this.fail<TaskSummary>(error, "task", taskId, version);
      if (toProjectError(error).reason === "version_conflict") {
        if (this.state.selectedTaskId === taskId) await this.selectTask(taskId);
        else await this.refreshProject();
      }
      return result;
    }
  }

  async moveTask(
    taskId: string,
    targetSectionId: string,
    afterTaskId: string | null,
    baseVersion?: number,
  ): Promise<ActionResult<TaskSummary>> {
    const current = this.state.tasks.find((t) => t.id === taskId);
    const version = baseVersion ?? current?.version;
    if (version === undefined)
      return this.fail({
        reason: "task_not_found",
        message: "Task not loaded",
      });
    try {
      const task = await this.api.projects.moveTask({
        taskId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("tsk"),
        targetSectionId,
        afterTaskId,
      });
      this.mergeTaskLocal(task);
      return {
        ok: true,
        data: this.state.tasks.find((t) => t.id === taskId) ?? task,
      };
    } catch (error) {
      const result = this.fail<TaskSummary>(error, "task", taskId, version);
      if (
        toProjectError(error).reason === "version_conflict" ||
        toProjectError(error).reason === "conflict"
      ) {
        await this.refreshProject();
      }
      return result;
    }
  }

  async deleteTask(
    taskId: string,
  ): Promise<ActionResult<Record<string, never>>> {
    const current =
      this.state.tasks.find((t) => t.id === taskId) ??
      (this.state.selectedTask?.id === taskId
        ? this.state.selectedTask
        : undefined);
    if (!current)
      return this.fail({
        reason: "task_not_found",
        message: "Task not loaded",
      });
    try {
      const data = await this.api.projects.deleteTask({
        taskId,
        baseVersion: current.version,
        clientRequestId: this.nextRequestId("tsk"),
      });
      this.set({
        tasks: this.state.tasks.filter((t) => t.id !== taskId),
        selectedTaskId:
          this.state.selectedTaskId === taskId
            ? null
            : this.state.selectedTaskId,
        selectedTask:
          this.state.selectedTaskId === taskId ? null : this.state.selectedTask,
        comments:
          this.state.selectedTaskId === taskId ? [] : this.state.comments,
      });
      return { ok: true, data };
    } catch (error) {
      const result = this.fail<Record<string, never>>(
        error,
        "task",
        taskId,
        current.version,
      );
      if (toProjectError(error).reason === "version_conflict")
        await this.refreshProject();
      return result;
    }
  }

  async selectTask(
    taskId: string | null,
  ): Promise<ActionResult<TaskDetail | null>> {
    if (taskId === null) {
      this.set({
        selectedTaskId: null,
        selectedTask: null,
        comments: [],
        commentsNextCursor: undefined,
      });
      return { ok: true, data: null };
    }
    this.set({
      selectedTaskId: taskId,
      comments: [],
      commentsNextCursor: undefined,
    });
    this.patchLoading({ task: true, comments: true });
    try {
      const detail = await this.api.projects.getTask({ taskId });
      let comments: TaskComment[] = [];
      let nextCursor: string | undefined;
      try {
        const res = await this.api.projects.listTaskComments({
          taskId,
          limit: 200,
        });
        comments = res.comments;
        nextCursor = res.nextCursor;
      } catch {
        comments = [];
      }
      if (this.state.selectedTaskId !== taskId)
        return { ok: true, data: detail };
      this.set({
        selectedTask: detail,
        comments,
        commentsNextCursor: nextCursor,
        tasks: this.state.tasks.some((t) => t.id === detail.id)
          ? this.state.tasks.map((t) =>
              t.id === detail.id ? { ...t, ...detail } : t,
            )
          : this.state.tasks,
      });
      return { ok: true, data: detail };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ task: false, comments: false });
    }
  }

  async loadMoreComments(): Promise<ActionResult<TaskComment[]>> {
    const taskId = this.state.selectedTaskId;
    const cursor = this.state.commentsNextCursor;
    if (!taskId || !cursor) return { ok: true, data: [] };
    try {
      const page = await this.api.projects.listTaskComments({
        taskId,
        cursor,
        limit: 200,
      });
      this.set({
        comments: mergeCommentPages(this.state.comments, page.comments),
        commentsNextCursor: page.nextCursor,
      });
      return { ok: true, data: page.comments };
    } catch (error) {
      return this.fail(error);
    }
  }

  async toggleWatch(
    taskId: string,
    watching: boolean,
  ): Promise<ActionResult<{ taskId: string; watching: boolean }>> {
    try {
      const res = await this.api.projects.toggleTaskWatch({
        taskId,
        watching,
        clientRequestId: this.nextRequestId("tsk"),
      });
      const extraPatch = (t: TaskSummary): TaskSummary => ({
        ...t,
        watching: res.watching,
      });
      this.set({
        tasks: this.state.tasks.map((t) =>
          t.id === taskId ? extraPatch(t) : t,
        ),
        selectedTask:
          this.state.selectedTask?.id === taskId
            ? { ...this.state.selectedTask, watching: res.watching }
            : this.state.selectedTask,
      });
      return { ok: true, data: res };
    } catch (error) {
      return this.fail(error);
    }
  }

  /* ---------------- checklist ---------------- */

  async addChecklistItem(
    input: Omit<AddChecklistItemRequest, "clientRequestId">,
  ): Promise<ActionResult<ChecklistItem>> {
    try {
      const item = await this.api.projects.addChecklistItem({
        ...input,
        clientRequestId: this.nextRequestId("chk"),
      });
      this.upsertChecklist(item);
      this.applyTaskVersion(item.taskId, item.taskVersion);
      return { ok: true, data: item };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateChecklistItem(
    itemId: string,
    patch: { text?: string; done?: boolean },
    baseVersion?: number,
  ): Promise<ActionResult<ChecklistItem>> {
    const current = this.state.selectedTask?.checklist.find(
      (c) => c.id === itemId,
    );
    const version = baseVersion ?? current?.version;
    if (version === undefined)
      return this.fail({
        reason: "checklist_item_not_found",
        message: "Item not loaded",
      });
    try {
      const item = await this.api.projects.updateChecklistItem({
        itemId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("chk"),
        ...patch,
      });
      this.upsertChecklist(item);
      this.applyTaskVersion(item.taskId, item.taskVersion);
      return { ok: true, data: item };
    } catch (error) {
      return this.fail(error, "checklist", itemId, version);
    }
  }

  async deleteChecklistItem(
    itemId: string,
    baseVersion?: number,
  ): Promise<ActionResult<TaskVersionedResponse>> {
    const current = this.state.selectedTask?.checklist.find(
      (c) => c.id === itemId,
    );
    const version = baseVersion ?? current?.version;
    if (version === undefined)
      return this.fail({
        reason: "checklist_item_not_found",
        message: "Item not loaded",
      });
    try {
      const data = await this.api.projects.deleteChecklistItem({
        itemId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("chk"),
      });
      const detail = this.state.selectedTask;
      if (detail) {
        this.set({
          selectedTask: {
            ...detail,
            checklist: detail.checklist.filter((c) => c.id !== itemId),
          },
        });
        this.applyTaskVersion(detail.id, data.taskVersion);
      }
      return { ok: true, data };
    } catch (error) {
      return this.fail(error, "checklist", itemId, version);
    }
  }
}

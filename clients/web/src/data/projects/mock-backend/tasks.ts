/* Mock Projects domain: task create/list/update/move/delete, watch toggle, validation, and sorting. */
import type {
  CreateTaskRequest,
  DeleteTaskRequest,
  EmptyResponse,
  GetTaskRequest,
  ListMyTasksRequest,
  ListMyTasksResponse,
  ListTasksRequest,
  ListTasksResponse,
  MoveTaskRequest,
  Project,
  ProjectSection,
  Task,
  TaskDetail,
  TaskWatchState,
  ToggleTaskWatchRequest,
  UpdateTaskRequest,
} from "../../../core/projects/types.ts";
import {
  TASK_DESCRIPTION_MAX_BYTES,
  TASK_TITLE_MAX,
  TASKS_PER_PROJECT_MAX,
} from "../../../core/projects/types.ts";
import { compareRank, rankAfter } from "../../../core/projects/rank.ts";
import { planTaskMove } from "../../../core/projects/move.ts";
import {
  trimNfc,
  validateDueDate,
  validatePriority,
  validateTaskDescription,
  validateTaskTitle,
} from "../../../core/projects/validation.ts";
import { formatTaskKey } from "../../../core/projects/version.ts";
import {
  clampLimit,
  clone,
  invalid,
  notFound,
  parseCursorOffset,
  pmError,
} from "./helpers.ts";
import { StructureDomain } from "./structure.ts";

export abstract class TasksDomain extends StructureDomain {
  private validateTaskInput(
    project: Project,
    input: {
      title?: string;
      descriptionMarkdown?: string;
      assigneeId?: string | null;
      priority?: Task["priority"];
      dueDate?: string | null;
      labelIds?: string[];
    },
  ): void {
    if (input.title !== undefined) {
      const err = validateTaskTitle(input.title);
      if (err)
        throw invalid("invalid_task_title", err, "title", TASK_TITLE_MAX);
    }
    if (input.descriptionMarkdown !== undefined) {
      const err = validateTaskDescription(input.descriptionMarkdown);
      if (err)
        throw invalid(
          "invalid_task_description",
          err,
          "descriptionMarkdown",
          TASK_DESCRIPTION_MAX_BYTES,
        );
    }
    if (input.priority !== undefined) {
      const err = validatePriority(input.priority);
      if (err) throw invalid("invalid_priority", err, "priority");
    }
    if (input.dueDate !== undefined) {
      const err = validateDueDate(input.dueDate);
      if (err) throw invalid("invalid_due_date", err, "dueDate");
    }
    if (
      input.assigneeId !== undefined &&
      input.assigneeId !== null &&
      input.assigneeId !== ""
    ) {
      this.validateAssignee(project, input.assigneeId);
    }
    if (input.labelIds !== undefined) {
      this.validateLabels(project.id, input.labelIds);
    }
  }

  createTask(req: CreateTaskRequest): Task {
    const userId = this.caller();
    return this.idem("createTask", req.clientRequestId, () => {
      const { project, perms } = this.requirePerm(
        req.projectId,
        userId,
        "editTasks",
      );
      this.validateTaskInput(project, {
        title: req.title,
        descriptionMarkdown: req.descriptionMarkdown,
        assigneeId: req.assigneeId,
        priority: req.priority,
        dueDate: req.dueDate,
        labelIds: req.labelIds,
      });
      const liveTasks = Object.values(this.state.tasks).filter(
        (t) => t.projectId === project.id && !t.deletedAt,
      );
      if (liveTasks.length >= TASKS_PER_PROJECT_MAX) {
        throw pmError("task_limit_reached", "Task limit reached", {
          limit: TASKS_PER_PROJECT_MAX,
        });
      }
      let section: ProjectSection | undefined;
      if (req.sectionId && req.sectionId.trim() !== "") {
        section = this.validateTaskSection(project.id, req.sectionId);
      } else {
        const sections = this.sortedSections(project.id);
        section = sections.find((s) => s.kind === "todo") ?? sections[0];
      }
      if (!section) throw notFound("section_not_found", "Section not found");
      const number = (this.state.nextTaskNumber[project.id] =
        (this.state.nextTaskNumber[project.id] ?? 0) + 1);
      const now = this.iso();
      const sectionTasks = this.sortedTasksInSection(section.id);
      const taskId = this.id("tsk");
      const task: Task = {
        id: taskId,
        projectId: project.id,
        projectKey: project.key,
        sectionId: section.id,
        number,
        taskRef: formatTaskKey(project.key, number),
        title: trimNfc(req.title),
        descriptionMarkdown: req.descriptionMarkdown ?? "",
        assigneeId:
          req.assigneeId && req.assigneeId.trim() ? req.assigneeId : null,
        priority: req.priority ?? "none",
        dueDate: req.dueDate && req.dueDate.trim() ? req.dueDate : null,
        labelIds: [...(req.labelIds ?? [])],
        createdBy: userId,
        completedAt: section.kind === "done" ? now : null,
        rank: rankAfter(sectionTasks.at(-1)?.rank ?? null),
        version: 1,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      this.state.tasks[taskId] = task;
      const watchers = [userId];
      if (task.assigneeId && !watchers.includes(task.assigneeId))
        watchers.push(task.assigneeId);
      this.state.extras[taskId] = {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers,
      };
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "task_created", { task: this.taskView(task, userId) });
      if (task.assigneeId) {
        this.notify(project, "assigned", [task.assigneeId], userId, task.id);
      }
      void perms;
      this.commit();
      return this.taskView(task, userId);
    });
  }

  getTask(req: GetTaskRequest): TaskDetail {
    const userId = this.caller();
    const ctx = this.taskContext(req.taskId, userId);
    return clone(this.taskDetailView(ctx.task, userId, ctx));
  }

  private taskMatchesList(
    task: Task,
    req: ListTasksRequest,
    userId: string,
  ): boolean {
    if (task.deletedAt) return false;
    if (req.sectionId && task.sectionId !== req.sectionId) return false;
    if (req.assigneeId !== undefined && req.assigneeId !== "") {
      if (req.assigneeId === "none" || req.assigneeId === "unassigned") {
        if (task.assigneeId) return false;
      } else if (task.assigneeId !== req.assigneeId) {
        return false;
      }
    }
    if (req.labelId && !task.labelIds.includes(req.labelId)) return false;
    if (req.priority !== undefined && task.priority !== req.priority)
      return false;
    const status = req.status ?? "all";
    if (status === "open" && task.completedAt) return false;
    if (status === "completed" && !task.completedAt) return false;
    if (req.dueBefore && (!task.dueDate || task.dueDate > req.dueBefore))
      return false;
    if (req.dueAfter && (!task.dueDate || task.dueDate < req.dueAfter))
      return false;
    void userId;
    return true;
  }

  private sortTaskList(
    tasks: Task[],
    sort: ListTasksRequest["sort"] = "board",
  ): Task[] {
    const priorityRank: Record<Task["priority"], number> = {
      none: 0,
      low: 1,
      medium: 2,
      high: 3,
      urgent: 4,
    };
    if (sort === "due") {
      return tasks.sort((a, b) => {
        const da = a.dueDate ?? "9999-12-31";
        const db = b.dueDate ?? "9999-12-31";
        if (da !== db) return da < db ? -1 : 1;
        return compareRank(a, b);
      });
    }
    if (sort === "priority") {
      return tasks.sort((a, b) => {
        const pa = priorityRank[a.priority];
        const pb = priorityRank[b.priority];
        if (pa !== pb) return pb - pa;
        return compareRank(a, b);
      });
    }
    if (sort === "updated") {
      return tasks.sort((a, b) => {
        if (a.updatedAt !== b.updatedAt)
          return a.updatedAt < b.updatedAt ? 1 : -1;
        return compareRank(a, b);
      });
    }
    return tasks.sort((a, b) => {
      const sa = this.state.sections[a.sectionId];
      const sb = this.state.sections[b.sectionId];
      if (sa && sb && sa.rank !== sb.rank) return sa.rank < sb.rank ? -1 : 1;
      return compareRank(a, b);
    });
  }

  listTasks(req: ListTasksRequest): ListTasksResponse {
    const userId = this.caller();
    this.projectAccess(req.projectId, userId);
    const limit = clampLimit(req.limit, 100, 200);
    const offset = parseCursorOffset(req.cursor);
    const all = this.sortTaskList(
      Object.values(this.state.tasks).filter(
        (t) =>
          t.projectId === req.projectId && this.taskMatchesList(t, req, userId),
      ),
      req.sort ?? "board",
    );
    const page = all.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < all.length
        ? `o:${offset + page.length}`
        : undefined;
    return {
      tasks: page.map((t) => this.taskView(t, userId)),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  listMyTasks(req: ListMyTasksRequest): ListMyTasksResponse {
    const userId = this.caller();
    const limit = clampLimit(req.limit, 100, 200);
    const offset = parseCursorOffset(req.cursor);
    const status = req.status ?? "open";
    const all = Object.values(this.state.tasks)
      .filter((t) => !t.deletedAt && t.assigneeId === userId)
      .filter((t) => {
        const project = this.state.projects[t.projectId];
        if (!project || project.deletedAt) return false;
        if (req.workspaceId && project.workspaceId !== req.workspaceId)
          return false;
        try {
          this.projectAccess(t.projectId, userId);
        } catch {
          return false;
        }
        if (status === "open" && t.completedAt) return false;
        if (status === "completed" && !t.completedAt) return false;
        return true;
      })
      .sort((a, b) => {
        const da = a.dueDate ?? "9999-12-31";
        const db = b.dueDate ?? "9999-12-31";
        if (da !== db) return da < db ? -1 : 1;
        return a.updatedAt < b.updatedAt ? 1 : -1;
      });
    const page = all.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < all.length
        ? `o:${offset + page.length}`
        : undefined;
    return {
      tasks: page.map((t) => this.taskView(t, userId)),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  updateTask(req: UpdateTaskRequest): Task {
    const userId = this.caller();
    return this.idem("updateTask", req.clientRequestId, () => {
      const ctx = this.taskContext(req.taskId, userId);
      const { task, project, perms } = ctx;
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      if (req.baseVersion !== task.version) {
        throw pmError("version_conflict", "Task changed on another device", {
          code: "failed_precondition",
          currentRevision: task.version,
        });
      }
      const nextAssignee = req.clearAssignee
        ? null
        : req.assigneeId === undefined
          ? task.assigneeId
          : req.assigneeId || null;
      const nextDue = req.clearDueDate
        ? null
        : req.dueDate === undefined
          ? task.dueDate
          : req.dueDate || null;
      this.validateTaskInput(project, {
        title: req.title,
        descriptionMarkdown: req.descriptionMarkdown,
        priority: req.priority,
        dueDate: nextDue,
        assigneeId:
          nextAssignee !== task.assigneeId && nextAssignee !== null
            ? nextAssignee
            : undefined,
        labelIds: req.clearLabels ? undefined : req.labelIds,
      });
      if (req.title !== undefined) task.title = trimNfc(req.title);
      if (req.descriptionMarkdown !== undefined)
        task.descriptionMarkdown = req.descriptionMarkdown;
      if (req.priority !== undefined) task.priority = req.priority;
      const assigneeChanged = nextAssignee !== task.assigneeId;
      task.assigneeId = nextAssignee;
      task.dueDate = nextDue;
      if (req.clearLabels) {
        task.labelIds = [];
      } else if (req.labelIds !== undefined) {
        task.labelIds = [...req.labelIds];
      }
      task.version += 1;
      task.updatedAt = this.iso();
      project.version += 1;
      project.updatedAt = task.updatedAt;
      if (assigneeChanged) {
        const extra = (this.state.extras[task.id] ??= {
          checklist: [],
          links: [],
          attachmentIds: [],
          watchers: [],
        });
        if (task.assigneeId && !extra.watchers.includes(task.assigneeId)) {
          extra.watchers.push(task.assigneeId);
        }
      }
      this.emit(project, "task_updated", { task: this.taskView(task, userId) });
      if (assigneeChanged && task.assigneeId) {
        this.notify(project, "assigned", [task.assigneeId], userId, task.id);
      }
      this.commit();
      return this.taskView(task, userId);
    });
  }

  moveTask(req: MoveTaskRequest): Task {
    const userId = this.caller();
    return this.idem("moveTask", req.clientRequestId, () => {
      const ctx = this.taskContext(req.taskId, userId);
      const { task, project, perms } = ctx;
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      if (req.baseVersion !== task.version) {
        throw pmError("version_conflict", "Task changed on another device", {
          code: "failed_precondition",
          currentRevision: task.version,
        });
      }
      const sections = this.sortedSections(project.id);
      const tasks = Object.values(this.state.tasks).filter(
        (t) => t.projectId === project.id && !t.deletedAt,
      );
      const afterId = req.afterTaskId ? req.afterTaskId : null;
      const plan = planTaskMove(tasks, sections, {
        taskId: task.id,
        targetSectionId: req.targetSectionId,
        afterTaskId: afterId,
        baseVersion: req.baseVersion,
      });
      if (!plan.ok) {
        if (plan.reason === "task_not_found")
          throw notFound("task_not_found", "Task not found");
        if (plan.reason === "section_not_found")
          throw notFound("section_not_found", "Section not found");
        if (plan.reason === "version_conflict") {
          throw pmError("version_conflict", "Task changed on another device", {
            code: "failed_precondition",
            currentRevision: plan.currentRevision,
          });
        }
        throw pmError("conflict", "Move anchor vanished", { retryable: true });
      }
      if (plan.rebalance) {
        for (const id of Object.keys(plan.rebalance)) {
          const t = this.state.tasks[id];
          if (t && t.id !== task.id) t.rank = plan.rebalance[id];
        }
      }
      const target = sections.find((s) => s.id === req.targetSectionId)!;
      const now = this.iso();
      task.sectionId = target.id;
      task.rank = plan.rank;
      task.completedAt =
        plan.completedChange === "completed"
          ? now
          : plan.completedChange === "reopened"
            ? null
            : task.completedAt;
      task.version += 1;
      task.updatedAt = now;
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "task_moved", { task: this.taskView(task, userId) });
      if (plan.completedChange === "completed") {
        const extra = this.state.extras[task.id];
        const recipients = new Set<string>([
          ...(extra?.watchers ?? []),
          task.createdBy,
          ...(task.assigneeId ? [task.assigneeId] : []),
        ]);
        this.notify(project, "completed", recipients, userId, task.id);
      }
      this.commit();
      return this.taskView(task, userId);
    });
  }

  deleteTask(req: DeleteTaskRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("deleteTask", req.clientRequestId, () => {
      const task = this.state.tasks[req.taskId];
      if (!task) throw notFound("task_not_found", "Task not found");
      const { project, perms } = this.projectAccess(task.projectId, userId);
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      if (task.deletedAt) return {};
      if (req.baseVersion !== task.version) {
        throw pmError("version_conflict", "Task changed on another device", {
          code: "failed_precondition",
          currentRevision: task.version,
        });
      }
      const now = this.iso();
      task.deletedAt = now;
      task.version += 1;
      task.updatedAt = now;
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "task_deleted", {
        task: this.taskView(task, userId),
        taskDeleted: {
          taskId: task.id,
          projectId: project.id,
          version: task.version,
          deletedAtMs: this.now(),
        },
      });
      this.commit();
      return {};
    });
  }

  toggleTaskWatch(req: ToggleTaskWatchRequest): TaskWatchState {
    const userId = this.caller();
    return this.idem("toggleTaskWatch", req.clientRequestId, () => {
      const ctx = this.taskContext(req.taskId, userId);
      if (!ctx.perms.watch) {
        throw pmError(
          "project_permission_denied",
          "Watching is not available",
          {
            code: "permission_denied",
          },
        );
      }
      const extra = (this.state.extras[ctx.task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      const has = extra.watchers.includes(userId);
      if (req.watching && !has) extra.watchers.push(userId);
      if (!req.watching && has)
        extra.watchers = extra.watchers.filter((id) => id !== userId);
      this.commit();
      return { taskId: ctx.task.id, watching: req.watching };
    });
  }
}

/* Projects controller core: state fields, snapshot subscriptions, error/conflict plumbing, shared fetch and local-state helpers. */
import type { ChatApi } from "../../../core/api/types.ts";
import {
  newClientRequestId,
  toProjectError,
} from "../../../core/projects/version.ts";
import {
  ProjectEventSequencer,
  mergeCommentPages,
  mergeTasks,
} from "../../../core/projects/events.ts";
import {
  filterMyTasks,
  sortSections,
  unreadCount,
} from "../../../core/projects/selectors.ts";
import type {
  ChecklistItem,
  Label,
  Project,
  ProjectSection,
  Task,
  TaskComment,
  TaskDetail,
  TaskSummary,
  ProjectView,
} from "../../../core/projects/types.ts";
import {
  createInitialProjectsSnapshot,
  MAX_TASK_PAGES,
  type ActionResult,
  type ProjectConflictState,
  type ProjectsControllerOptions,
  type ProjectsLoadingState,
  type ProjectsSnapshot,
} from "./state.ts";

export abstract class ProjectsControllerCore {
  protected readonly api: ChatApi;
  protected readonly nextRequestId: (prefix: string) => string;
  protected state: ProjectsSnapshot;
  protected readonly listeners = new Set<
    (snapshot: ProjectsSnapshot) => void
  >();
  protected sequencer: ProjectEventSequencer | null = null;
  protected unsubscribeRealtime: (() => void) | null = null;
  protected disposed = false;
  abstract loadProjects(
    workspaceId?: string,
    includeArchived?: boolean,
  ): Promise<ActionResult<Project[]>>;
  abstract refreshProject(): Promise<ActionResult<ProjectView>>;
  abstract selectTask(
    taskId: string | null,
  ): Promise<ActionResult<TaskDetail | null>>;

  constructor(options: ProjectsControllerOptions) {
    this.api = options.api;
    this.nextRequestId = options.nextRequestId ?? newClientRequestId;
    this.state = createInitialProjectsSnapshot(options.workspaceId ?? "chat");
  }

  /* ---------------- snapshot/subscription ---------------- */

  getSnapshot(): ProjectsSnapshot {
    return this.state;
  }

  subscribe(listener: (snapshot: ProjectsSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  protected set(patch: Partial<ProjectsSnapshot>): void {
    this.state = { ...this.state, ...patch };
    if (this.disposed) return;
    for (const listener of [...this.listeners]) listener(this.state);
  }

  protected patchLoading(patch: Partial<ProjectsLoadingState>): void {
    this.set({ loading: { ...this.state.loading, ...patch } });
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeRealtime?.();
    this.unsubscribeRealtime = null;
    this.listeners.clear();
  }

  /* ---------------- error plumbing ---------------- */

  protected fail<T>(
    error: unknown,
    conflictEntity?: ProjectConflictState["entity"],
    entityId?: string,
    baseVersion?: number,
  ): ActionResult<T> {
    const err = toProjectError(error);
    if (err.reason === "version_conflict") {
      this.set({
        conflict: {
          entity: conflictEntity ?? "task",
          ...(entityId ? { entityId } : {}),
          message: "Someone else changed this first. Latest version loaded.",
          currentVersion: err.currentRevision,
          baseVersion,
        },
        error: null,
      });
    } else if (err.reason === "conflict") {
      this.set({
        error: {
          ...err,
          message: "The board changed while you were moving. Refreshing…",
          retryable: true,
        },
      });
    } else {
      this.set({ error: err });
    }
    return { ok: false, error: err };
  }

  clearError(): void {
    this.set({ error: null });
  }

  clearConflict(): void {
    this.set({ conflict: null });
  }

  protected async fetchAllTasks(
    projectId: string,
  ): Promise<ActionResult<TaskSummary[]>> {
    this.patchLoading({ tasks: true });
    try {
      const all: TaskSummary[] = [];
      let cursor: string | undefined;
      let guard = 0;
      do {
        const page = await this.api.projects.listTasks({
          projectId,
          sort: "board",
          status: "all",
          ...(cursor ? { cursor } : {}),
          limit: 200,
        });
        all.push(...page.tasks);
        cursor = page.nextCursor;
        guard += 1;
      } while (cursor && guard < MAX_TASK_PAGES);
      if (this.state.activeProjectId === projectId) {
        this.set({ tasks: mergeTasks([], all), tasksNextCursor: cursor });
      }
      return { ok: true, data: all };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ tasks: false });
    }
  }

  /* ---------------- local state helpers ---------------- */

  protected applyProject(project: Project): void {
    this.set({
      projects: this.state.projects.map((p) =>
        p.id === project.id ? { ...p, ...project } : p,
      ),
      view:
        this.state.view && this.state.view.project.id === project.id
          ? {
              ...this.state.view,
              project: {
                ...this.state.view.project,
                ...project,
                callerPermissions:
                  project.callerPermissions ??
                  this.state.view.project.callerPermissions,
              },
            }
          : this.state.view,
    });
  }

  protected upsertSection(section: ProjectSection): void {
    const view = this.state.view;
    if (!view || section.projectId !== view.project.id) return;
    const exists = view.sections.some((s) => s.id === section.id);
    const sections = exists
      ? view.sections.map((s) => (s.id === section.id ? section : s))
      : [...view.sections, section];
    this.set({ view: { ...view, sections: sortSections(sections) } });
  }

  protected mergeTaskLocal(task: Task): void {
    const labels = this.state.view?.labels ?? [];
    const existing = this.state.tasks.find((t) => t.id === task.id);
    const merged: TaskSummary = {
      ...(existing ?? {}),
      ...task,
      labels: labels.filter((l) => task.labelIds.includes(l.id)),
    };
    const exists = !!existing;
    const tasks = exists
      ? this.state.tasks.map((t) => (t.id === task.id ? merged : t))
      : [...this.state.tasks, merged];
    const detail = this.state.selectedTask;
    this.set({
      tasks,
      selectedTask:
        detail && detail.id === task.id
          ? {
              ...detail,
              ...task,
              labels: labels.filter((l) => task.labelIds.includes(l.id)),
            }
          : detail,
    });
  }

  protected addTaskLocal(task: Task, labels: Label[]): void {
    const summary: TaskSummary = {
      ...task,
      labels: labels.filter((l) => task.labelIds.includes(l.id)),
    };
    if (this.state.tasks.some((t) => t.id === task.id)) {
      this.mergeTaskLocal(task);
      return;
    }
    this.set({ tasks: [...this.state.tasks, summary] });
  }

  protected upsertChecklist(item: ChecklistItem): void {
    const detail = this.state.selectedTask;
    if (!detail) return;
    const exists = detail.checklist.some((c) => c.id === item.id);
    const checklist = exists
      ? detail.checklist.map((c) => (c.id === item.id ? item : c))
      : [...detail.checklist, item];
    this.set({
      selectedTask: {
        ...detail,
        checklist: checklist.sort((a, b) =>
          a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0,
        ),
      },
    });
  }

  /** Adopt a server-returned parent task version after a child-entity write. */
  protected applyTaskVersion(taskId: string, taskVersion?: number): void {
    if (taskVersion === undefined) return;
    const hasTask = this.state.tasks.some((t) => t.id === taskId);
    const detail = this.state.selectedTask;
    const nextDetail =
      detail && detail.id === taskId
        ? { ...detail, version: Math.max(detail.version, taskVersion) }
        : detail;
    if (!hasTask && nextDetail === detail) return;
    this.set({
      ...(hasTask
        ? {
            tasks: this.state.tasks.map((t) =>
              t.id === taskId
                ? { ...t, version: Math.max(t.version, taskVersion) }
                : t,
            ),
          }
        : {}),
      ...(nextDetail !== detail ? { selectedTask: nextDetail } : {}),
    });
  }

  protected mergeCommentLocal(comment: TaskComment): void {
    const comments = mergeCommentPages(this.state.comments, [comment]);
    const detail = this.state.selectedTask;
    if (detail && detail.id === comment.taskId) {
      const count = comments.filter((c) => !c.deletedAt).length;
      this.set({ comments, selectedTask: { ...detail, commentCount: count } });
    } else {
      this.set({ comments });
    }
  }

  protected async refreshTasksAfterStructureChange(): Promise<void> {
    const projectId = this.state.activeProjectId;
    if (!projectId) return;
    await this.fetchAllTasks(projectId);
  }

  /** Recompute myTasks from current state after task moves (offline helper). */
  deriveMyTasks(
    viewerId: string,
    sectionsByProject: Record<string, readonly ProjectSection[]> = {},
  ): TaskSummary[] {
    return filterMyTasks(this.state.tasks, viewerId, "all", sectionsByProject);
  }

  unreadNotifications(): number {
    return (
      this.state.notificationsUnread || unreadCount(this.state.notifications)
    );
  }
}

/* Projects controller domain: open/close/refresh project, task pagination, realtime event ingestion, sync, filters, and board/list views. */
import type { RealtimeEvent } from "../../../core/api/types.ts";
import {
  ProjectEventSequencer,
  applyProjectEventToDetail,
  applyProjectEventToTasks,
  applyProjectEventToView,
  mergeTasks,
  type TaskDetailCache,
} from "../../../core/projects/events.ts";
import {
  DEFAULT_TASK_FILTER,
  buildBoardColumns,
  buildListGroups,
  filterTasks,
  sortTasks,
  sortSections,
  type BoardColumn,
  type ListGroup,
  type TaskFilter,
  type TaskFilterContext,
} from "../../../core/projects/selectors.ts";
import type {
  ProjectEvent,
  ProjectSyncSnapshot,
  ProjectView,
  TaskDetail,
  TaskSort,
  TaskSummary,
} from "../../../core/projects/types.ts";
import type { ActionResult } from "./state.ts";
import { ProjectsControllerDomain } from "./projects.ts";

export abstract class WorkspaceDomain extends ProjectsControllerDomain {
  /* ---------------- project workspace ---------------- */

  async openProject(projectId: string): Promise<ActionResult<ProjectView>> {
    this.closeProject();
    this.set({
      activeProjectId: projectId,
      status: "loading",
      selectedTaskId: null,
      selectedTask: null,
      comments: [],
      conflict: null,
      error: null,
    });
    this.patchLoading({ project: true, tasks: true });
    try {
      const view = await this.api.projects.getProject({ projectId });
      if (this.state.activeProjectId !== projectId) {
        return { ok: true, data: view };
      }
      this.sequencer = new ProjectEventSequencer(projectId, view.activitySeq);
      this.set({ view, status: "ready", error: null });
      this.subscribeRealtime(projectId);
      const tasksResult = await this.fetchAllTasks(projectId);
      if (!tasksResult.ok) return tasksResult;
      return { ok: true, data: view };
    } catch (error) {
      this.set({ status: "error" });
      return this.fail(error);
    } finally {
      this.patchLoading({ project: false, tasks: false });
    }
  }

  closeProject(): void {
    this.unsubscribeRealtime?.();
    this.unsubscribeRealtime = null;
    this.sequencer = null;
    this.set({
      activeProjectId: null,
      view: null,
      tasks: [],
      tasksNextCursor: undefined,
      selectedTaskId: null,
      selectedTask: null,
      comments: [],
      commentsNextCursor: undefined,
      conflict: null,
    });
  }

  async refreshProject(): Promise<ActionResult<ProjectView>> {
    const projectId = this.state.activeProjectId;
    if (!projectId)
      return this.fail({ reason: "not_found", message: "No project open" });
    try {
      const view = await this.api.projects.getProject({ projectId });
      if (this.state.activeProjectId !== projectId)
        return { ok: true, data: view };
      this.sequencer?.reset(view.activitySeq);
      this.set({ view, status: "ready" });
      const tasks = await this.fetchAllTasks(projectId);
      if (!tasks.ok) return tasks;
      if (this.state.selectedTaskId)
        await this.selectTask(this.state.selectedTaskId);
      return { ok: true, data: view };
    } catch (error) {
      return this.fail(error);
    }
  }

  async loadMoreTasks(): Promise<ActionResult<TaskSummary[]>> {
    const { activeProjectId, tasksNextCursor } = this.state;
    if (!activeProjectId || !tasksNextCursor) return { ok: true, data: [] };
    try {
      const page = await this.api.projects.listTasks({
        projectId: activeProjectId,
        sort: "board",
        status: "all",
        cursor: tasksNextCursor,
        limit: 200,
      });
      const merged = mergeTasks(this.state.tasks, page.tasks);
      this.set({ tasks: merged, tasksNextCursor: page.nextCursor });
      return { ok: true, data: page.tasks };
    } catch (error) {
      return this.fail(error);
    }
  }

  /* ---------------- realtime + sync ---------------- */

  private subscribeRealtime(projectId: string): void {
    this.unsubscribeRealtime?.();
    this.unsubscribeRealtime = null;
    let subscribedOnce = false;
    try {
      this.unsubscribeRealtime = this.api.realtime.subscribe(
        [],
        (event) => this.ingestRealtimeEvent(event),
        [projectId],
        {
          onSubscribed: (channel) => {
            if (channel !== `project:${projectId}`) return;
            const reconnect = subscribedOnce;
            subscribedOnce = true;
            void this.resyncFromRealtime(projectId, reconnect);
          },
        },
      );
    } catch {
      this.unsubscribeRealtime = null;
    }
  }

  private async resyncFromRealtime(
    projectId: string,
    refreshDetail: boolean,
  ): Promise<void> {
    if (this.disposed || this.state.activeProjectId !== projectId) return;
    const res = await this.syncProject();
    if (!res.ok || !refreshDetail) return;
    if (this.disposed || this.state.activeProjectId !== projectId) return;
    const selected = this.state.selectedTaskId;
    if (selected) await this.selectTask(selected);
  }

  /** Public entry for externally wired realtime transports (e.g. Centrifugo
   * project channel / user channel decoded into API RealtimeEvent). */
  ingestRealtimeEvent(event: RealtimeEvent): void {
    if (this.disposed) return;
    if (event.kind === "project") {
      void this.ingestProjectEvent(event.event);
      return;
    }
    if (event.kind === "user") {
      const userEvent = event.event;
      if (userEvent.notificationSummary) {
        this.set({
          notificationsUnread: userEvent.notificationSummary.unreadCount,
          notificationSummaryUnread: userEvent.notificationSummary.unreadCount,
        });
      }
      const access = userEvent.projectAccessChanged;
      if (access && access.access === "revoked") {
        if (this.state.activeProjectId === access.projectId) {
          this.closeProject();
        }
        this.set({
          projects: this.state.projects.filter(
            (p) => !(p.id === access.projectId && p.visibility === "private"),
          ),
        });
      } else if (access && access.access === "granted") {
        void this.loadProjects();
      }
    }
  }

  /** Apply a live ProjectEvent through the seq sequencer. */
  async ingestProjectEvent(event: ProjectEvent): Promise<void> {
    if (event.projectId !== this.state.activeProjectId) return;
    if (!this.sequencer) {
      this.sequencer = new ProjectEventSequencer(
        event.projectId,
        this.state.view?.activitySeq ?? 0,
      );
    }
    const result = this.sequencer.ingest(event);
    if (result.apply.length > 0) this.applyEvents(result.apply);
    if (result.gap) await this.syncProject();
  }

  private applyEvents(events: ProjectEvent[]): void {
    let view = this.state.view;
    let tasks = this.state.tasks;
    let detail: TaskDetailCache | null = this.state.selectedTask
      ? {
          task: this.state.selectedTask,
          comments: Object.fromEntries(
            this.state.comments.map((c) => [c.id, c]),
          ),
          commentOrder: this.state.comments.map((c) => c.id),
        }
      : null;
    let comments = this.state.comments;
    for (const event of events) {
      if (view) view = applyProjectEventToView(view, event);
      tasks = applyProjectEventToTasks(tasks, event);
      if (detail) {
        const before = detail;
        detail = applyProjectEventToDetail(detail, event);
        if (detail !== before) {
          if (!detail) {
            this.set({
              view,
              tasks,
              selectedTask: null,
              selectedTaskId: null,
              comments: [],
            });
            return;
          }
          comments = detail.commentOrder
            .map((id) => detail!.comments[id])
            .filter(Boolean);
        }
      }
      if (event.type === "project_updated" && event.project) {
        this.applyProject(event.project);
      }
    }
    if (detail && this.state.selectedTask) {
      const updatedDetail: TaskDetail = {
        ...this.state.selectedTask,
        ...detail.task,
      };
      this.set({
        view,
        tasks,
        selectedTask: updatedDetail,
        comments,
      });
    } else {
      this.set({ view, tasks, comments });
    }
  }

  async syncProject(): Promise<ActionResult<ProjectSyncSnapshot | null>> {
    const projectId = this.state.activeProjectId;
    if (!projectId) return { ok: true, data: null };
    this.set({ syncing: true });
    try {
      let guard = 0;
      let snapshot: ProjectSyncSnapshot | null = null;
      while (guard < 10) {
        guard += 1;
        const afterSeq =
          this.sequencer?.seq ?? this.state.view?.activitySeq ?? 0;
        const res = await this.api.projects.syncProject({
          projectId,
          afterSeq,
          limit: 200,
        });
        if (res.fullSnapshot && res.snapshot) {
          snapshot = res.snapshot;
          this.sequencer?.reset(res.nextSeq);
          let view = this.state.view;
          if (view) {
            view = {
              ...view,
              project: { ...view.project, ...res.snapshot.project },
              sections: res.snapshot.sections,
              labels: res.snapshot.labels,
              activitySeq: res.nextSeq,
            };
            this.set({ view });
          }
          void this.fetchAllTasks(projectId);
        } else {
          const sync = this.sequencer?.applySync(
            res.events,
            res.nextSeq,
            res.hasMore,
            false,
          );
          if (sync?.needsResync) {
            /* handled above */
          } else if (res.events.length > 0) {
            this.applyEvents(res.events);
            this.sequencer?.reset(res.nextSeq);
          } else if (res.nextSeq > (this.sequencer?.seq ?? 0)) {
            this.sequencer?.reset(res.nextSeq);
          }
        }
        if (!res.hasMore) break;
      }
      return { ok: true, data: snapshot };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.set({ syncing: false });
    }
  }

  /* ---------------- filters/views ---------------- */

  setFilter(patch: Partial<TaskFilter>): void {
    this.set({ filter: { ...this.state.filter, ...patch } });
  }

  resetFilter(): void {
    this.set({ filter: { ...DEFAULT_TASK_FILTER } });
  }

  setSort(sort: TaskSort): void {
    this.set({ sort });
  }

  /** Filtered + sorted tasks for list view. */
  visibleTasks(): TaskSummary[] {
    const view = this.state.view;
    if (!view) return [];
    const ctx: TaskFilterContext = {
      sections: view.sections,
      labels: view.labels,
    };
    const filtered = filterTasks(this.state.tasks, this.state.filter, ctx);
    return sortTasks(filtered, this.state.sort, view.sections);
  }

  boardColumns(): BoardColumn[] {
    const view = this.state.view;
    if (!view) return [];
    const ctx: TaskFilterContext = {
      sections: view.sections,
      labels: view.labels,
    };
    const filtered = filterTasks(this.state.tasks, this.state.filter, ctx);
    return buildBoardColumns(sortSections(view.sections), filtered);
  }

  listGroups(): ListGroup[] {
    const view = this.state.view;
    if (!view) return [];
    const ctx: TaskFilterContext = {
      sections: view.sections,
      labels: view.labels,
    };
    const filtered = filterTasks(this.state.tasks, this.state.filter, ctx);
    return buildListGroups(view.sections, filtered, this.state.sort);
  }
}

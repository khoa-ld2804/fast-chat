/* Framework-agnostic Projects workspace controller. Pure TS (no Qwik/DOM):
 * owns load/mutation orchestration over ChatApi.projects, applies realtime
 * ProjectEvents in seq order (gap → SyncProject), exposes immutable snapshots
 * for Qwik signals. */
import type {
  ChatApi,
  RealtimeEvent,
} from "../../core/api/types.ts";
import {
  newClientRequestId,
  toProjectError,
} from "../../core/projects/version.ts";
import {
  ProjectEventSequencer,
  applyProjectEventToDetail,
  applyProjectEventToTasks,
  applyProjectEventToView,
  mergeCommentPages,
  mergeTasks,
  type TaskDetailCache,
} from "../../core/projects/events.ts";
import {
  DEFAULT_TASK_FILTER,
  buildBoardColumns,
  buildListGroups,
  filterMyTasks,
  filterTasks,
  sortTasks,
  sortSections,
  unreadCount,
  type BoardColumn,
  type ListGroup,
  type TaskFilter,
  type TaskFilterContext,
} from "../../core/projects/selectors.ts";
import type {
  AddChecklistItemRequest,
  AddTaskLinkRequest,
  BindTaskAttachmentRequest,
  ChecklistItem,
  CreateLabelRequest,
  CreateProjectRequest,
  CreateSectionRequest,
  CreateTaskRequest,
  DeleteLabelRequest,
  Label,
  ListNotificationsRequest,
  Notification,
  Project,
  ProjectError,
  ProjectEvent,
  ProjectMember,
  ProjectSection,
  ProjectSyncSnapshot,
  ProjectView,
  ResolveTaskRefsResponse,
  SearchTasksRequest,
  SetProjectMemberRequest,
  Task,
  TaskComment,
  TaskDetail,
  TaskLink,
  TaskSearchHit,
  TaskSort,
  TaskSummary,
  TaskVersionedResponse,
  UpdateLabelRequest,
  UpdateProjectRequest,
  UpdateSectionRequest,
  UpdateTaskRequest,
} from "../../core/projects/types.ts";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: ProjectError };

export interface ProjectConflictState {
  entity: "project" | "task" | "section" | "label" | "comment" | "checklist";
  entityId?: string;
  message: string;
  currentVersion?: number;
  baseVersion?: number;
}

export interface ProjectsLoadingState {
  projects: boolean;
  project: boolean;
  tasks: boolean;
  task: boolean;
  comments: boolean;
  myTasks: boolean;
  notifications: boolean;
  saving: boolean;
  search: boolean;
}

export interface ProjectsSnapshot {
  status: "idle" | "loading" | "ready" | "error";
  workspaceId: string;
  includeArchived: boolean;
  projects: Project[];
  projectsNextCursor?: string;
  activeProjectId: string | null;
  view: ProjectView | null;
  tasks: TaskSummary[];
  tasksNextCursor?: string;
  selectedTaskId: string | null;
  selectedTask: TaskDetail | null;
  comments: TaskComment[];
  commentsNextCursor?: string;
  myTasks: TaskSummary[];
  myTasksNextCursor?: string;
  notifications: Notification[];
  notificationsUnread: number;
  notificationsNextCursor?: string;
  filter: TaskFilter;
  sort: TaskSort;
  searchQuery: string;
  searchResults: TaskSearchHit[];
  searchNextCursor?: string;
  loading: ProjectsLoadingState;
  error: ProjectError | null;
  conflict: ProjectConflictState | null;
  /** Latest notification summary pushed over user channel. */
  notificationSummaryUnread?: number;
  /** True when realtime reported a gap being filled by SyncProject. */
  syncing: boolean;
}

export interface ProjectsControllerOptions {
  api: ChatApi;
  workspaceId?: string;
  /** Injectable clock/request-id generator for tests. */
  nextRequestId?: (prefix: string) => string;
}

const MAX_TASK_PAGES = 25;

export function createInitialProjectsSnapshot(workspaceId = "chat"): ProjectsSnapshot {
  return {
    status: "idle",
    workspaceId,
    includeArchived: false,
    projects: [],
    activeProjectId: null,
    view: null,
    tasks: [],
    selectedTaskId: null,
    selectedTask: null,
    comments: [],
    myTasks: [],
    notifications: [],
    notificationsUnread: 0,
    filter: { ...DEFAULT_TASK_FILTER },
    sort: "board",
    searchQuery: "",
    searchResults: [],
    loading: {
      projects: false,
      project: false,
      tasks: false,
      task: false,
      comments: false,
      myTasks: false,
      notifications: false,
      saving: false,
      search: false,
    },
    error: null,
    conflict: null,
    syncing: false,
  };
}

export class ProjectsController {
  private readonly api: ChatApi;
  private readonly nextRequestId: (prefix: string) => string;
  private state: ProjectsSnapshot;
  private readonly listeners = new Set<(snapshot: ProjectsSnapshot) => void>();
  private sequencer: ProjectEventSequencer | null = null;
  private unsubscribeRealtime: (() => void) | null = null;
  private disposed = false;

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

  private set(patch: Partial<ProjectsSnapshot>): void {
    this.state = { ...this.state, ...patch };
    if (this.disposed) return;
    for (const listener of [...this.listeners]) listener(this.state);
  }

  private patchLoading(patch: Partial<ProjectsLoadingState>): void {
    this.set({ loading: { ...this.state.loading, ...patch } });
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeRealtime?.();
    this.unsubscribeRealtime = null;
    this.listeners.clear();
  }

  /* ---------------- error plumbing ---------------- */

  private fail<T>(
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

  /* ---------------- projects list ---------------- */

  async loadProjects(
    workspaceId: string = this.state.workspaceId,
    includeArchived: boolean = this.state.includeArchived,
  ): Promise<ActionResult<Project[]>> {
    this.patchLoading({ projects: true });
    try {
      const all: Project[] = [];
      let cursor: string | undefined;
      let guard = 0;
      do {
        const page = await this.api.projects.listProjects({
          workspaceId,
          includeArchived,
          ...(cursor ? { cursor } : {}),
          limit: 100,
        });
        all.push(...page.projects);
        cursor = page.nextCursor;
        guard += 1;
      } while (cursor && guard < 10);
      this.set({
        workspaceId,
        includeArchived,
        projects: all,
        status: this.state.activeProjectId ? this.state.status : "ready",
        error: null,
      });
      return { ok: true, data: all };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ projects: false });
    }
  }

  async createProject(
    input: Omit<CreateProjectRequest, "clientRequestId" | "workspaceId"> & {
      workspaceId?: string;
    },
  ): Promise<ActionResult<Project>> {
    try {
      const project = await this.api.projects.createProject({
        clientRequestId: this.nextRequestId("prj"),
        workspaceId: input.workspaceId ?? this.state.workspaceId,
        name: input.name,
        ...(input.key !== undefined ? { key: input.key } : {}),
        ...(input.descriptionMarkdown !== undefined
          ? { descriptionMarkdown: input.descriptionMarkdown }
          : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      });
      this.set({
        projects: [project, ...this.state.projects.filter((p) => p.id !== project.id)],
        error: null,
      });
      return { ok: true, data: project };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateProject(
    projectId: string,
    patch: Omit<UpdateProjectRequest, "projectId" | "baseVersion" | "clientRequestId">,
    baseVersion?: number,
  ): Promise<ActionResult<Project>> {
    const version = baseVersion ?? this.state.view?.project.version ?? this.state.projects.find((p) => p.id === projectId)?.version;
    if (version === undefined) {
      return this.fail({ reason: "not_found", message: "Project not loaded" });
    }
    try {
      const project = await this.api.projects.updateProject({
        projectId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("prj"),
        ...patch,
      });
      this.applyProject(project);
      return { ok: true, data: project };
    } catch (error) {
      const result = this.fail<Project>(error, "project", projectId, version);
      if (toProjectError(error).reason === "version_conflict") {
        await this.refreshProject();
      }
      return result;
    }
  }

  async archiveProject(projectId: string, archive: boolean): Promise<ActionResult<Project>> {
    const version = this.state.view?.project.id === projectId ? this.state.view.project.version : this.state.projects.find((p) => p.id === projectId)?.version;
    if (version === undefined) return this.fail({ reason: "not_found", message: "Project not loaded" });
    try {
      const req = { projectId, baseVersion: version, clientRequestId: this.nextRequestId("prj") };
      const project = archive
        ? await this.api.projects.archiveProject(req)
        : await this.api.projects.unarchiveProject(req);
      this.applyProject(project);
      return { ok: true, data: project };
    } catch (error) {
      const result = this.fail<Project>(error, "project", projectId, version);
      if (toProjectError(error).reason === "version_conflict") await this.refreshProject();
      return result;
    }
  }

  async deleteProject(projectId: string, confirmKey: string): Promise<ActionResult<Record<string, never>>> {
    const view = this.state.view?.project.id === projectId ? this.state.view : null;
    const project = view?.project ?? this.state.projects.find((p) => p.id === projectId);
    if (!project) return this.fail({ reason: "not_found", message: "Project not loaded" });
    try {
      const data = await this.api.projects.deleteProject({
        projectId,
        baseVersion: project.version,
        clientRequestId: this.nextRequestId("prj"),
        confirmKey,
      });
      this.unsubscribeRealtime?.();
      this.unsubscribeRealtime = null;
      this.sequencer = null;
      this.set({
        projects: this.state.projects.filter((p) => p.id !== projectId),
        activeProjectId: this.state.activeProjectId === projectId ? null : this.state.activeProjectId,
        view: this.state.view?.project.id === projectId ? null : this.state.view,
        tasks: this.state.view?.project.id === projectId ? [] : this.state.tasks,
        selectedTaskId: this.state.view?.project.id === projectId ? null : this.state.selectedTaskId,
        selectedTask: this.state.view?.project.id === projectId ? null : this.state.selectedTask,
        comments: this.state.view?.project.id === projectId ? [] : this.state.comments,
      });
      return { ok: true, data };
    } catch (error) {
      const result = this.fail<Record<string, never>>(error, "project", projectId, project.version);
      if (toProjectError(error).reason === "version_conflict") await this.refreshProject();
      return result;
    }
  }

  async joinProject(projectId: string): Promise<ActionResult<ProjectMember>> {
    try {
      const member = await this.api.projects.joinProject({
        projectId,
        clientRequestId: this.nextRequestId("prj"),
      });
      const view = await this.api.projects.getProject({ projectId });
      if (this.state.activeProjectId === projectId) {
        this.set({ view, tasks: this.state.tasks });
      }
      return { ok: true, data: member };
    } catch (error) {
      return this.fail(error);
    }
  }

  async listMembers(projectId: string): Promise<ActionResult<ProjectMember[]>> {
    try {
      const res = await this.api.projects.listProjectMembers({ projectId });
      if (this.state.view?.project.id === projectId) {
        this.set({ view: { ...this.state.view, members: res.members } });
      }
      return { ok: true, data: res.members };
    } catch (error) {
      return this.fail(error);
    }
  }

  async setMember(
    projectId: string,
    input: Omit<SetProjectMemberRequest, "projectId" | "clientRequestId">,
  ): Promise<ActionResult<ProjectMember>> {
    try {
      const member = await this.api.projects.setProjectMember({
        projectId,
        userId: input.userId,
        role: input.role,
        clientRequestId: this.nextRequestId("prj"),
      });
      const view = this.state.view;
      if (view?.project.id === projectId) {
        const exists = view.members.some((m) => m.userId === member.userId);
        this.set({
          view: {
            ...view,
            members: exists
              ? view.members.map((m) => (m.userId === member.userId ? member : m))
              : [...view.members, member],
          },
        });
      }
      return { ok: true, data: member };
    } catch (error) {
      return this.fail(error);
    }
  }

  async removeMember(projectId: string, userId: string): Promise<ActionResult<Record<string, never>>> {
    try {
      const data = await this.api.projects.removeProjectMember({
        projectId,
        userId,
        clientRequestId: this.nextRequestId("prj"),
      });
      const view = this.state.view;
      if (view?.project.id === projectId) {
        this.set({ view: { ...view, members: view.members.filter((m) => m.userId !== userId) } });
      }
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }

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
    if (!projectId) return this.fail({ reason: "not_found", message: "No project open" });
    try {
      const view = await this.api.projects.getProject({ projectId });
      if (this.state.activeProjectId !== projectId) return { ok: true, data: view };
      this.sequencer?.reset(view.activitySeq);
      this.set({ view, status: "ready" });
      const tasks = await this.fetchAllTasks(projectId);
      if (!tasks.ok) return tasks;
      if (this.state.selectedTaskId) await this.selectTask(this.state.selectedTaskId);
      return { ok: true, data: view };
    } catch (error) {
      return this.fail(error);
    }
  }

  private async fetchAllTasks(projectId: string): Promise<ActionResult<TaskSummary[]>> {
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

  private async resyncFromRealtime(projectId: string, refreshDetail: boolean): Promise<void> {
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
      this.sequencer = new ProjectEventSequencer(event.projectId, this.state.view?.activitySeq ?? 0);
    }
    const result = this.sequencer.ingest(event);
    if (result.apply.length > 0) this.applyEvents(result.apply);
    if (result.gap) await this.syncProject();
  }

  private applyEvents(events: ProjectEvent[]): void {
    let view = this.state.view;
    let tasks = this.state.tasks;
    let detail: TaskDetailCache | null = this.state.selectedTask
      ? { task: this.state.selectedTask, comments: Object.fromEntries(this.state.comments.map((c) => [c.id, c])), commentOrder: this.state.comments.map((c) => c.id) }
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
          comments = detail.commentOrder.map((id) => detail!.comments[id]).filter(Boolean);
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
        const afterSeq = this.sequencer?.seq ?? this.state.view?.activitySeq ?? 0;
        const res = await this.api.projects.syncProject({ projectId, afterSeq, limit: 200 });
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
    const ctx: TaskFilterContext = { sections: view.sections, labels: view.labels };
    const filtered = filterTasks(this.state.tasks, this.state.filter, ctx);
    return buildBoardColumns(sortSections(view.sections), filtered);
  }

  listGroups(): ListGroup[] {
    const view = this.state.view;
    if (!view) return [];
    const ctx: TaskFilterContext = { sections: view.sections, labels: view.labels };
    const filtered = filterTasks(this.state.tasks, this.state.filter, ctx);
    return buildListGroups(view.sections, filtered, this.state.sort);
  }

  /* ---------------- sections & labels ---------------- */

  async createSection(input: Omit<CreateSectionRequest, "clientRequestId">): Promise<ActionResult<ProjectSection>> {
    const projectId = input.projectId || this.state.activeProjectId || "";
    try {
      const section = await this.api.projects.createSection({
        ...input,
        projectId,
        clientRequestId: this.nextRequestId("sec"),
      });
      this.upsertSection(section);
      return { ok: true, data: section };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateSection(
    input: Omit<UpdateSectionRequest, "clientRequestId">,
  ): Promise<ActionResult<ProjectSection>> {
    try {
      const section = await this.api.projects.updateSection({
        ...input,
        clientRequestId: this.nextRequestId("sec"),
      });
      this.upsertSection(section);
      if (input.kind !== undefined) {
        void this.refreshTasksAfterStructureChange();
      }
      return { ok: true, data: section };
    } catch (error) {
      const result = this.fail<ProjectSection>(error, "section", input.sectionId, input.baseVersion);
      return result;
    }
  }

  async moveSection(sectionId: string, afterSectionId: string | null): Promise<ActionResult<ProjectSection>> {
    const section = this.state.view?.sections.find((s) => s.id === sectionId);
    if (!section) return this.fail({ reason: "section_not_found", message: "Section not found" });
    try {
      const updated = await this.api.projects.moveSection({
        sectionId,
        baseVersion: section.version,
        afterSectionId,
        clientRequestId: this.nextRequestId("sec"),
      });
      this.upsertSection(updated);
      return { ok: true, data: updated };
    } catch (error) {
      const result = this.fail<ProjectSection>(error, "section", sectionId, section.version);
      if (toProjectError(error).reason === "version_conflict") await this.refreshProject();
      return result;
    }
  }

  async deleteSection(sectionId: string, targetSectionId?: string): Promise<ActionResult<Record<string, never>>> {
    const section = this.state.view?.sections.find((s) => s.id === sectionId);
    if (!section) return this.fail({ reason: "section_not_found", message: "Section not found" });
    try {
      const data = await this.api.projects.deleteSection({
        sectionId,
        baseVersion: section.version,
        clientRequestId: this.nextRequestId("sec"),
        ...(targetSectionId ? { targetSectionId } : {}),
      });
      await this.refreshProject();
      return { ok: true, data };
    } catch (error) {
      return this.fail(error, "section", sectionId, section.version);
    }
  }

  async createLabel(input: Omit<CreateLabelRequest, "clientRequestId">): Promise<ActionResult<Label>> {
    try {
      const label = await this.api.projects.createLabel({
        ...input,
        clientRequestId: this.nextRequestId("lbl"),
      });
      const view = this.state.view;
      if (view && view.project.id === input.projectId) {
        this.set({ view: { ...view, labels: [...view.labels, label] } });
      }
      return { ok: true, data: label };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateLabel(input: Omit<UpdateLabelRequest, "clientRequestId">): Promise<ActionResult<Label>> {
    try {
      const label = await this.api.projects.updateLabel({
        ...input,
        clientRequestId: this.nextRequestId("lbl"),
      });
      const view = this.state.view;
      if (view) {
        this.set({
          view: { ...view, labels: view.labels.map((l) => (l.id === label.id ? label : l)) },
          tasks: this.state.tasks.map((t) => ({
            ...t,
            labels: t.labels?.map((l) => (l.id === label.id ? label : l)),
          })),
        });
      }
      return { ok: true, data: label };
    } catch (error) {
      return this.fail(error, "label", input.labelId, input.baseVersion);
    }
  }

  async deleteLabel(input: Omit<DeleteLabelRequest, "clientRequestId">): Promise<ActionResult<Record<string, never>>> {
    try {
      const data = await this.api.projects.deleteLabel({
        ...input,
        clientRequestId: this.nextRequestId("lbl"),
      });
      const view = this.state.view;
      if (view) {
        this.set({
          view: { ...view, labels: view.labels.filter((l) => l.id !== input.labelId) },
          tasks: this.state.tasks.map((t) => ({
            ...t,
            labelIds: t.labelIds.filter((id) => id !== input.labelId),
            labels: t.labels?.filter((l) => l.id !== input.labelId),
          })),
        });
      }
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }

  /* ---------------- tasks ---------------- */

  async createTask(input: Omit<CreateTaskRequest, "clientRequestId">): Promise<ActionResult<TaskSummary>> {
    try {
      const task = await this.api.projects.createTask({
        ...input,
        clientRequestId: this.nextRequestId("tsk"),
      });
      const view = this.state.view;
      this.addTaskLocal(task, view?.labels ?? []);
      return { ok: true, data: this.state.tasks.find((t) => t.id === task.id) ?? task };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateTask(
    taskId: string,
    patch: Omit<UpdateTaskRequest, "taskId" | "baseVersion" | "clientRequestId">,
    baseVersion?: number,
  ): Promise<ActionResult<TaskSummary>> {
    const current = this.state.selectedTask?.id === taskId ? this.state.selectedTask : this.state.tasks.find((t) => t.id === taskId);
    const version = baseVersion ?? current?.version;
    if (version === undefined) return this.fail({ reason: "task_not_found", message: "Task not loaded" });
    try {
      const task = await this.api.projects.updateTask({
        taskId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("tsk"),
        ...patch,
      });
      this.mergeTaskLocal(task);
      return { ok: true, data: this.state.tasks.find((t) => t.id === taskId) ?? task };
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
    if (version === undefined) return this.fail({ reason: "task_not_found", message: "Task not loaded" });
    try {
      const task = await this.api.projects.moveTask({
        taskId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("tsk"),
        targetSectionId,
        afterTaskId,
      });
      this.mergeTaskLocal(task);
      return { ok: true, data: this.state.tasks.find((t) => t.id === taskId) ?? task };
    } catch (error) {
      const result = this.fail<TaskSummary>(error, "task", taskId, version);
      if (toProjectError(error).reason === "version_conflict" || toProjectError(error).reason === "conflict") {
        await this.refreshProject();
      }
      return result;
    }
  }

  async deleteTask(taskId: string): Promise<ActionResult<Record<string, never>>> {
    const current = this.state.tasks.find((t) => t.id === taskId) ?? (this.state.selectedTask?.id === taskId ? this.state.selectedTask : undefined);
    if (!current) return this.fail({ reason: "task_not_found", message: "Task not loaded" });
    try {
      const data = await this.api.projects.deleteTask({
        taskId,
        baseVersion: current.version,
        clientRequestId: this.nextRequestId("tsk"),
      });
      this.set({
        tasks: this.state.tasks.filter((t) => t.id !== taskId),
        selectedTaskId: this.state.selectedTaskId === taskId ? null : this.state.selectedTaskId,
        selectedTask: this.state.selectedTaskId === taskId ? null : this.state.selectedTask,
        comments: this.state.selectedTaskId === taskId ? [] : this.state.comments,
      });
      return { ok: true, data };
    } catch (error) {
      const result = this.fail<Record<string, never>>(error, "task", taskId, current.version);
      if (toProjectError(error).reason === "version_conflict") await this.refreshProject();
      return result;
    }
  }

  async selectTask(taskId: string | null): Promise<ActionResult<TaskDetail | null>> {
    if (taskId === null) {
      this.set({ selectedTaskId: null, selectedTask: null, comments: [], commentsNextCursor: undefined });
      return { ok: true, data: null };
    }
    this.set({ selectedTaskId: taskId, comments: [], commentsNextCursor: undefined });
    this.patchLoading({ task: true, comments: true });
    try {
      const detail = await this.api.projects.getTask({ taskId });
      let comments: TaskComment[] = [];
      let nextCursor: string | undefined;
      try {
        const res = await this.api.projects.listTaskComments({ taskId, limit: 200 });
        comments = res.comments;
        nextCursor = res.nextCursor;
      } catch {
        comments = [];
      }
      if (this.state.selectedTaskId !== taskId) return { ok: true, data: detail };
      this.set({
        selectedTask: detail,
        comments,
        commentsNextCursor: nextCursor,
        tasks: this.state.tasks.some((t) => t.id === detail.id)
          ? this.state.tasks.map((t) => (t.id === detail.id ? { ...t, ...detail } : t))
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
      const page = await this.api.projects.listTaskComments({ taskId, cursor, limit: 200 });
      this.set({
        comments: mergeCommentPages(this.state.comments, page.comments),
        commentsNextCursor: page.nextCursor,
      });
      return { ok: true, data: page.comments };
    } catch (error) {
      return this.fail(error);
    }
  }

  async toggleWatch(taskId: string, watching: boolean): Promise<ActionResult<{ taskId: string; watching: boolean }>> {
    try {
      const res = await this.api.projects.toggleTaskWatch({
        taskId,
        watching,
        clientRequestId: this.nextRequestId("tsk"),
      });
      const extraPatch = (t: TaskSummary): TaskSummary => ({ ...t, watching: res.watching });
      this.set({
        tasks: this.state.tasks.map((t) => (t.id === taskId ? extraPatch(t) : t)),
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
    const current = this.state.selectedTask?.checklist.find((c) => c.id === itemId);
    const version = baseVersion ?? current?.version;
    if (version === undefined) return this.fail({ reason: "checklist_item_not_found", message: "Item not loaded" });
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

  async deleteChecklistItem(itemId: string, baseVersion?: number): Promise<ActionResult<TaskVersionedResponse>> {
    const current = this.state.selectedTask?.checklist.find((c) => c.id === itemId);
    const version = baseVersion ?? current?.version;
    if (version === undefined) return this.fail({ reason: "checklist_item_not_found", message: "Item not loaded" });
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
    if (version === undefined) return this.fail({ reason: "comment_not_found", message: "Comment not loaded" });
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

  async deleteComment(commentId: string, baseVersion?: number): Promise<ActionResult<TaskComment>> {
    const current = this.state.comments.find((c) => c.id === commentId);
    const version = baseVersion ?? current?.version;
    if (version === undefined) return this.fail({ reason: "comment_not_found", message: "Comment not loaded" });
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
        this.set({ selectedTask: { ...detail, links: [...detail.links, link] } });
      }
      this.applyTaskVersion(input.taskId, taskVersion);
      return { ok: true, data: link };
    } catch (error) {
      return this.fail(error);
    }
  }

  async removeTaskLink(linkId: string): Promise<ActionResult<TaskVersionedResponse>> {
    try {
      const data = await this.api.projects.removeTaskLink({
        linkId,
        clientRequestId: this.nextRequestId("lnk"),
      });
      const detail = this.state.selectedTask;
      if (detail) {
        this.set({ selectedTask: { ...detail, links: detail.links.filter((l) => l.id !== linkId) } });
        this.applyTaskVersion(detail.id, data.taskVersion);
      }
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }

  async bindAttachment(
    input: Omit<BindTaskAttachmentRequest, "clientRequestId">,
  ): Promise<ActionResult<import("../../core/projects/types.ts").TaskAttachment>> {
    try {
      const stored = await this.api.projects.bindTaskAttachment({
        ...input,
        clientRequestId: this.nextRequestId("att"),
      });
      const { taskVersion, ...attachment } = stored;
      const detail = this.state.selectedTask;
      if (detail && detail.id === input.taskId) {
        this.set({ selectedTask: { ...detail, attachments: [...detail.attachments, attachment] } });
      }
      this.applyTaskVersion(input.taskId, taskVersion);
      return { ok: true, data: attachment };
    } catch (error) {
      return this.fail(error);
    }
  }

  async unbindAttachment(taskId: string, attachmentId: string): Promise<ActionResult<TaskVersionedResponse>> {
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
            attachments: detail.attachments.filter((a) => a.attachmentId !== attachmentId),
          },
        });
      }
      this.applyTaskVersion(taskId, data.taskVersion);
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }

  async createTaskFromMessage(messageId: string, projectId?: string, sectionId?: string): Promise<ActionResult<TaskSummary>> {
    const targetProject = projectId ?? this.state.activeProjectId;
    if (!targetProject) return this.fail({ reason: "not_found", message: "No project selected" });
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

  async resolveTaskRefs(taskIds: string[]): Promise<ActionResult<ResolveTaskRefsResponse>> {
    try {
      const data = await this.api.projects.resolveTaskRefs({ taskIds });
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }

  /* ---------------- My Tasks, notifications, search ---------------- */

  async loadMyTasks(workspaceId?: string, status: "open" | "completed" | "all" = "open"): Promise<ActionResult<TaskSummary[]>> {
    this.patchLoading({ myTasks: true });
    try {
      const all: TaskSummary[] = [];
      let cursor: string | undefined;
      let guard = 0;
      do {
        const res = await this.api.projects.listMyTasks({
          workspaceId: workspaceId ?? this.state.workspaceId,
          status,
          ...(cursor ? { cursor } : {}),
          limit: 200,
        });
        all.push(...res.tasks);
        cursor = res.nextCursor;
        guard += 1;
      } while (cursor && guard < 20);
      this.set({ myTasks: mergeTasks([], all), myTasksNextCursor: cursor });
      return { ok: true, data: this.state.myTasks };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ myTasks: false });
    }
  }

  async loadNotifications(
    input: Omit<ListNotificationsRequest, "cursor"> = {},
    append = false,
  ): Promise<ActionResult<Notification[]>> {
    this.patchLoading({ notifications: true });
    try {
      const cursor = append ? this.state.notificationsNextCursor : undefined;
      const res = await this.api.projects.listNotifications({
        workspaceId: input.workspaceId ?? this.state.workspaceId,
        unreadOnly: input.unreadOnly ?? false,
        ...(cursor ? { cursor } : {}),
        limit: input.limit ?? 50,
      });
      const existing = append ? this.state.notifications : [];
      const map = new Map(existing.map((n) => [n.id, n]));
      for (const n of res.notifications) map.set(n.id, n);
      const merged = [...map.values()].sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
      );
      this.set({
        notifications: merged,
        notificationsUnread: res.unreadCount,
        notificationsNextCursor: res.nextCursor,
      });
      return { ok: true, data: res.notifications };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ notifications: false });
    }
  }

  async markNotificationsRead(input: { ids?: string[]; all?: boolean; throughCreatedAt?: string }): Promise<ActionResult<number>> {
    try {
      const res = await this.api.projects.markNotificationsRead(input);
      const now = new Date().toISOString();
      this.set({
        notifications: this.state.notifications.map((n) => {
          if (n.readAt) return n;
          if (
            (input.all === true) ||
            (input.ids && input.ids.includes(n.id)) ||
            (input.throughCreatedAt !== undefined && n.createdAt <= input.throughCreatedAt)
          ) {
            return { ...n, readAt: now, version: n.version + 1 };
          }
          return n;
        }),
        notificationsUnread: res.unreadCount,
      });
      return { ok: true, data: res.unreadCount };
    } catch (error) {
      return this.fail(error);
    }
  }

  async searchTasks(input: Omit<SearchTasksRequest, "cursor"> & { append?: boolean }): Promise<ActionResult<TaskSearchHit[]>> {
    if (!this.api.search.searchTasks) {
      return this.fail({ reason: "not_implemented", message: "Task search is unavailable" });
    }
    this.patchLoading({ search: true });
    this.set({ searchQuery: input.query });
    try {
      const cursor = input.append ? this.state.searchNextCursor : undefined;
      const res = await this.api.search.searchTasks({
        query: input.query,
        ...(input.workspaceId !== undefined ? { workspaceId: input.workspaceId } : {}),
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {}),
        ...(cursor ? { cursor } : {}),
      });
      const hits = input.append ? [...this.state.searchResults, ...res.tasks] : res.tasks;
      const dedup = new Map(hits.map((h) => [h.id, h]));
      this.set({ searchResults: [...dedup.values()], searchNextCursor: res.nextCursor });
      return { ok: true, data: res.tasks };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ search: false });
    }
  }

  clearSearch(): void {
    this.set({ searchQuery: "", searchResults: [], searchNextCursor: undefined });
  }

  /* ---------------- local state helpers ---------------- */

  private applyProject(project: Project): void {
    this.set({
      projects: this.state.projects.map((p) => (p.id === project.id ? { ...p, ...project } : p)),
      view:
        this.state.view && this.state.view.project.id === project.id
          ? {
              ...this.state.view,
              project: {
                ...this.state.view.project,
                ...project,
                callerPermissions:
                  project.callerPermissions ?? this.state.view.project.callerPermissions,
              },
            }
          : this.state.view,
    });
  }

  private upsertSection(section: ProjectSection): void {
    const view = this.state.view;
    if (!view || section.projectId !== view.project.id) return;
    const exists = view.sections.some((s) => s.id === section.id);
    const sections = exists
      ? view.sections.map((s) => (s.id === section.id ? section : s))
      : [...view.sections, section];
    this.set({ view: { ...view, sections: sortSections(sections) } });
  }

  private mergeTaskLocal(task: Task): void {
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

  private addTaskLocal(task: Task, labels: Label[]): void {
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

  private upsertChecklist(item: ChecklistItem): void {
    const detail = this.state.selectedTask;
    if (!detail) return;
    const exists = detail.checklist.some((c) => c.id === item.id);
    const checklist = exists
      ? detail.checklist.map((c) => (c.id === item.id ? item : c))
      : [...detail.checklist, item];
    this.set({
      selectedTask: {
        ...detail,
        checklist: checklist.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0)),
      },
    });
  }

  /** Adopt a server-returned parent task version after a child-entity write. */
  private applyTaskVersion(taskId: string, taskVersion?: number): void {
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
              t.id === taskId ? { ...t, version: Math.max(t.version, taskVersion) } : t,
            ),
          }
        : {}),
      ...(nextDetail !== detail ? { selectedTask: nextDetail } : {}),
    });
  }

  private mergeCommentLocal(comment: TaskComment): void {
    const comments = mergeCommentPages(this.state.comments, [comment]);
    const detail = this.state.selectedTask;
    if (detail && detail.id === comment.taskId) {
      const count = comments.filter((c) => !c.deletedAt).length;
      this.set({ comments, selectedTask: { ...detail, commentCount: count } });
    } else {
      this.set({ comments });
    }
  }

  private async refreshTasksAfterStructureChange(): Promise<void> {
    const projectId = this.state.activeProjectId;
    if (!projectId) return;
    await this.fetchAllTasks(projectId);
  }

  /** Recompute myTasks from current state after task moves (offline helper). */
  deriveMyTasks(viewerId: string, sectionsByProject: Record<string, readonly ProjectSection[]> = {}): TaskSummary[] {
    return filterMyTasks(this.state.tasks, viewerId, "all", sectionsByProject);
  }

  unreadNotifications(): number {
    return this.state.notificationsUnread || unreadCount(this.state.notifications);
  }
}

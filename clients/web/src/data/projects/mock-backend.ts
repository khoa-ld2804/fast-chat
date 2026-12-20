/* Functional in-memory PM v1 mock backend implementing `ProjectApi`.
 * Deterministic, localStorage-persistable state, idempotency, optimistic
 * version checks, rank moves, activity seq + notification summary. Pure TS. */
import { ChatApiError } from "../../core/api/errors.ts";
import type {
  AddChecklistItemRequest,
  AddTaskLinkRequest,
  ArchiveProjectRequest,
  BindTaskAttachmentRequest,
  ChecklistItem,
  CreateLabelRequest,
  CreateProjectRequest,
  CreateSectionRequest,
  CreateTaskCommentRequest,
  CreateTaskFromMessageRequest,
  CreateTaskRequest,
  DeleteChecklistItemRequest,
  DeleteLabelRequest,
  DeleteProjectRequest,
  DeleteSectionRequest,
  DeleteTaskCommentRequest,
  DeleteTaskRequest,
  EmptyResponse,
  GetProjectRequest,
  GetTaskRequest,
  JoinProjectRequest,
  Label,
  ListMyTasksRequest,
  ListMyTasksResponse,
  ListNotificationsRequest,
  ListNotificationsResponse,
  ListProjectMembersRequest,
  ListProjectMembersResponse,
  ListProjectsRequest,
  ListProjectsResponse,
  ListTaskCommentsRequest,
  ListTaskCommentsResponse,
  ListTasksRequest,
  ListTasksResponse,
  MarkNotificationsReadRequest,
  MoveSectionRequest,
  MoveTaskRequest,
  Notification,
  NotificationsSummary,
  Project,
  ProjectEvent,
  ProjectMember,
  ProjectSection,
  ProjectView,
  RemoveProjectMemberRequest,
  RemoveTaskLinkRequest,
  ResolveTaskRefsRequest,
  ResolveTaskRefsResponse,
  SearchTasksRequest,
  SearchTasksResponse,
  SetProjectMemberRequest,
  SyncProjectRequest,
  SyncProjectResponse,
  Task,
  TaskAttachment,
  TaskComment,
  TaskDetail,
  TaskLink,
  TaskSearchHit,
  TaskSummary,
  TaskVersionedResponse,
  TaskWatchState,
  ToggleTaskWatchRequest,
  UnbindTaskAttachmentRequest,
  UpdateChecklistItemRequest,
  UpdateLabelRequest,
  UpdateProjectRequest,
  UpdateSectionRequest,
  UpdateTaskCommentRequest,
  UpdateTaskRequest,
} from "../../core/projects/types.ts";
import {
  CHECKLIST_PER_TASK_MAX,
  COMMENT_BODY_MAX_BYTES,
  DEFAULT_SECTION_NAMES,
  PROJECT_DESCRIPTION_MAX_BYTES,
  PROJECT_KEY_MAX,
  PROJECT_LABELS_MAX,
  PROJECT_MEMBERS_MAX,
  PROJECT_NAME_MAX,
  PROJECT_SECTIONS_MAX,
  PROJECTS_PER_WORKSPACE_MAX,
  SECTION_NAME_MAX,
  LABEL_NAME_MAX,
  TASK_ATTACHMENTS_MAX,
  TASK_DESCRIPTION_MAX_BYTES,
  TASK_LINKS_MAX,
  TASK_REFS_MAX,
  TASK_TITLE_MAX,
  TASKS_PER_PROJECT_MAX,
} from "../../core/projects/types.ts";
import {
  permissionsFor,
  validateLeadRetention,
  type MembershipState,
} from "../../core/projects/permissions.ts";
import {
  compareRank,
  rankAfter,
  rankForPlacement,
  rebalanceRanks,
} from "../../core/projects/rank.ts";
import { checkSectionDelete, planSectionMove, planTaskMove } from "../../core/projects/move.ts";
import {
  deriveProjectKey,
  isValidClientRequestId,
  trimNfc,
  validateChecklistText,
  validateCommentBody,
  validateCommentMentionHandles,
  validateDueDate,
  validateExternalUrl,
  validateLabelName,
  validateLabelTone,
  validatePriority,
  validateProjectDescription,
  validateProjectKey,
  validateProjectName,
  validateSectionKind,
  validateSectionName,
  validateTaskDescription,
  validateTaskLabelCount,
  validateTaskTitle,
  validateVisibility,
} from "../../core/projects/validation.ts";
import { sortComments } from "../../core/projects/events.ts";
import { formatTaskKey } from "../../core/projects/version.ts";

/* ---------------- state ---------------- */

export interface MockTaskExtra {
  checklist: ChecklistItem[];
  links: TaskLink[];
  attachmentIds: string[];
  watchers: string[];
}

export interface MockProjectsState {
  seq: number;
  projects: Record<string, Project>;
  sections: Record<string, ProjectSection>;
  labels: Record<string, Label>;
  tasks: Record<string, Task>;
  extras: Record<string, MockTaskExtra>;
  comments: Record<string, TaskComment>;
  members: Record<string, ProjectMember[]>;
  notifications: Record<string, Notification>;
  events: Record<string, ProjectEvent[]>;
  idempotency: Record<string, unknown>;
  nextTaskNumber: Record<string, number>;
  attachmentBindings: Record<string, string>;
}

export interface MockProjectUser {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
}

export interface MockProjectAttachment {
  id: string;
  filename: string;
  contentType?: string;
  size?: number;
  downloadUrl?: string;
  ownerId: string;
  status: string;
}

export interface MockProjectLinkTarget {
  accessible: boolean;
  title?: string;
  snippet?: string;
}

export interface MockProjectsHost {
  nowMs(): number;
  nextId(prefix: string): string;
  currentUserId(): string;
  getUser(userId: string): MockProjectUser | undefined;
  userByHandle(handle: string): MockProjectUser | undefined;
  workspaceExists(workspaceId: string): boolean;
  isWorkspaceMember(workspaceId: string, userId: string): boolean;
  isWorkspaceAdmin(workspaceId: string, userId: string): boolean;
  getAttachment(attachmentId: string): MockProjectAttachment | undefined;
  resolveLinkTarget(
    kind: TaskLink["kind"],
    refId: string,
    userId: string,
  ): MockProjectLinkTarget;
  resolveMessageSource(
    messageId: string,
    userId: string,
  ): { text: string; filename?: string } | null;
  publishProject(event: ProjectEvent): void;
  publishUser(userId: string, event: { type: string; [key: string]: unknown }): void;
  persist(): void;
}

export function createEmptyProjectsState(): MockProjectsState {
  return {
    seq: 0,
    projects: {},
    sections: {},
    labels: {},
    tasks: {},
    extras: {},
    comments: {},
    members: {},
    notifications: {},
    events: {},
    idempotency: {},
    nextTaskNumber: {},
    attachmentBindings: {},
  };
}

/* ---------------- error helpers ---------------- */

function pmError(
  reason: string,
  message: string,
  opts: {
    code?: string;
    field?: string;
    limit?: number;
    currentRevision?: number;
    retryable?: boolean;
  } = {},
): ChatApiError {
  return new ChatApiError(reason, message, {
    code: opts.code ?? codeForReason(reason),
    ...(opts.field ? { field: opts.field } : {}),
    ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
    ...(opts.currentRevision !== undefined ? { currentRevision: opts.currentRevision } : {}),
    ...(opts.retryable !== undefined ? { retryable: opts.retryable } : {}),
  });
}

function codeForReason(reason: string): string {
  if (reason.endsWith("_not_found")) return "not_found";
  if (reason === "project_permission_denied" || reason === "not_comment_author") {
    return "permission_denied";
  }
  if (
    reason === "project_key_exists" ||
    reason === "label_name_exists" ||
    reason === "section_name_exists" ||
    reason === "link_exists" ||
    reason === "attachment_already_bound"
  ) {
    return "already_exists";
  }
  if (
    reason === "version_conflict" ||
    reason.endsWith("_required") ||
    reason === "comment_deleted" ||
    reason === "section_not_empty" ||
    reason === "not_workspace_member" ||
    reason === "attachment_not_ready"
  ) {
    return "failed_precondition";
  }
  if (reason === "conflict") return "aborted";
  if (reason.endsWith("_limit_reached") || reason === "rate_limited" || reason === "overloaded") {
    return "resource_exhausted";
  }
  if (reason.startsWith("invalid_")) return "invalid_argument";
  return "internal";
}

function invalid(reason: string, message: string, field?: string, limit?: number): ChatApiError {
  return pmError(reason, message, { field, limit });
}

function notFound(reason: string, message: string): ChatApiError {
  return pmError(reason, message);
}

function requireRequestId(value: string | undefined, field = "clientRequestId"): string {
  if (!isValidClientRequestId(value)) {
    throw invalid("invalid_request_id", "clientRequestId must be 1–64 letters, digits, _ or -", field);
  }
  return value;
}

function clampLimit(value: number | undefined, def: number, max: number): number {
  if (!Number.isFinite(value ?? def)) return def;
  return Math.min(max, Math.max(1, Math.floor(value ?? def)));
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function nowIso(ms: number): string {
  return new Date(ms).toISOString();
}

/* ---------------- seed ---------------- */

export function createSeedProjectsState(
  host: Pick<MockProjectsHost, "nowMs" | "currentUserId" | "getUser">,
  options: { workspaceId?: string; skip?: boolean } = {},
): MockProjectsState {
  const state = createEmptyProjectsState();
  if (options.skip) return state;
  const workspaceId = options.workspaceId ?? "chat";
  const ownerId = host.currentUserId();
  const now = host.nowMs();
  const seedIso = nowIso(now - 3 * 86400000);
  let seq = 0;
  const id = (prefix: string) => `${prefix}_seed${(seq += 1)}`;

  const opsId = "prj_ops";
  state.projects[opsId] = {
    id: opsId,
    workspaceId,
    key: "OPS",
    name: "Operations & Launch",
    descriptionMarkdown:
      "Launch checklist, incident follow-ups, and the weekly ops rhythm.\n\n- Ship the **PM v1 beta**\n- Keep the `#design-review` room in the loop",
    visibility: "workspace",
    leadId: ownerId,
    status: "active",
    version: 1,
    activitySeq: 0,
    createdBy: ownerId,
    createdAt: seedIso,
    updatedAt: nowIso(now - 3600_000),
  };
  state.projects["prj_web"] = {
    id: "prj_web",
    workspaceId,
    key: "WEB",
    name: "Website Refresh",
    descriptionMarkdown: "Marketing site refresh with the new design system.",
    visibility: "workspace",
    leadId: ownerId,
    status: "active",
    version: 1,
    activitySeq: 0,
    createdBy: ownerId,
    createdAt: seedIso,
    updatedAt: nowIso(now - 7200_000),
  };

  const sectionSpecs: Array<{ name: string; kind: ProjectSection["kind"] }> = [
    { name: "Backlog", kind: "todo" },
    { name: "To do", kind: "todo" },
    { name: "In progress", kind: "in_progress" },
    { name: "In review", kind: "in_progress" },
    { name: "Done", kind: "done" },
  ];

  const projectRoles = [
    ["maya", "lead"],
    ["jonas", "editor"],
    ["priya", "editor"],
    ["sam", "viewer"],
  ] as const;

  for (const projectId of [opsId, "prj_web"]) {
    const members: ProjectMember[] = [
      {
        projectId,
        userId: ownerId,
        role: "lead",
        displayName: host.getUser(ownerId)?.displayName ?? "Alex Kim",
        handle: host.getUser(ownerId)?.handle ?? "alex",
        joinedAt: seedIso,
      },
    ];
    for (const [userId, role] of projectRoles) {
      const user = host.getUser(userId);
      if (!user) continue;
      members.push({
        projectId,
        userId,
        role,
        displayName: user.displayName,
        handle: user.handle,
        ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
        joinedAt: seedIso,
      });
    }
    state.members[projectId] = members;
    let rank = "";
    for (const spec of sectionSpecs) {
      const sectionId = `${id("sec")}_${projectId.slice(4)}`;
      rank = rankAfter(rank || null);
      state.sections[sectionId] = {
        id: sectionId,
        projectId,
        name: spec.name,
        kind: spec.kind,
        rank,
        version: 1,
        createdAt: seedIso,
        updatedAt: seedIso,
      };
    }
  }
  const opsSections = Object.values(state.sections).filter((s) => s.projectId === opsId);
  const webSections = Object.values(state.sections).filter((s) => s.projectId === "prj_web");
  const byName = (list: ProjectSection[], name: string) => list.find((s) => s.name === name)!;

  const labelSpecs: Array<[string, "Bug", Label["tone"]] | [string, "Design", Label["tone"]] | [string, "Launch", Label["tone"]]> = [
    [opsId, "Bug", "danger"],
    [opsId, "Design", "accent"],
    [opsId, "Launch", "warning"],
    ["prj_web", "Design", "accent"],
  ];
  const labelsByProject: Record<string, Label[]> = {};
  for (const [projectId, name, tone] of labelSpecs) {
    const labelId = id("lbl");
    const label: Label = {
      id: labelId,
      projectId,
      name,
      tone,
      version: 1,
      createdAt: seedIso,
      updatedAt: seedIso,
    };
    state.labels[labelId] = label;
    (labelsByProject[projectId] ??= []).push(label);
  }

  const seedTask = (
    projectId: string,
    sectionName: string,
    title: string,
    options: {
      assigneeId?: string | null;
      priority?: Task["priority"];
      dueOffsetDays?: number | null;
      description?: string;
      labels?: string[];
      checklist?: Array<[string, boolean]>;
    } = {},
  ): Task => {
    const project = state.projects[projectId];
    const section = byName(projectId === opsId ? opsSections : webSections, sectionName);
    const number = (state.nextTaskNumber[projectId] = (state.nextTaskNumber[projectId] ?? 0) + 1);
    const taskId = id("tsk");
    const sectionTasks = Object.values(state.tasks)
      .filter((t) => t.sectionId === section.id)
      .sort(compareRank);
    const rank = rankAfter(sectionTasks.at(-1)?.rank ?? null);
    const dueDate =
      options.dueOffsetDays === undefined || options.dueOffsetDays === null
        ? null
        : new Date(now + options.dueOffsetDays * 86400000).toISOString().slice(0, 10);
    const task: Task = {
      id: taskId,
      projectId,
      projectKey: project.key,
      sectionId: section.id,
      number,
      taskRef: formatTaskKey(project.key, number),
      title,
      descriptionMarkdown: options.description ?? "",
      assigneeId: options.assigneeId ?? null,
      priority: options.priority ?? "none",
      dueDate,
      labelIds: (options.labels ?? []).map(
        (name) => labelsByProject[projectId]?.find((l) => l.name === name)?.id ?? "",
      ).filter(Boolean),
      createdBy: ownerId,
      completedAt: section.kind === "done" ? nowIso(now - 86400000) : null,
      rank,
      version: 1,
      createdAt: seedIso,
      updatedAt: nowIso(now - 3600_000),
      deletedAt: null,
    };
    state.tasks[taskId] = task;
    const checklist: ChecklistItem[] = (options.checklist ?? []).map(([text, done], index) => ({
      id: id("chk"),
      taskId,
      text,
      done,
      rank: rankAfter(index === 0 ? null : `1${String(index).padStart(2, "0")}`),
      version: 1,
      createdAt: seedIso,
      updatedAt: seedIso,
    }));
    state.extras[taskId] = {
      checklist,
      links: [],
      attachmentIds: [],
      watchers: [ownerId, ...(options.assigneeId ? [options.assigneeId] : [])].filter(
        (v, i, a) => a.indexOf(v) === i,
      ),
    };
    return task;
  };

  seedTask(opsId, "In progress", "Ship Project Management v1 beta", {
    assigneeId: "alex",
    priority: "high",
    dueOffsetDays: 2,
    description: "Wire the board, list, task detail, and My Tasks views to `ProjectService`.",
    labels: ["Launch"],
    checklist: [
      ["Board and list views", true],
      ["Task detail panel", true],
      ["Realtime sync + conflict toast", false],
    ],
  });
  seedTask(opsId, "To do", "Draft launch announcement", {
    assigneeId: "maya",
    priority: "medium",
    dueOffsetDays: 5,
    labels: ["Launch", "Design"],
  });
  seedTask(opsId, "To do", "Audit notification email copy", {
    assigneeId: null,
    priority: "low",
    dueOffsetDays: null,
  });
  seedTask(opsId, "In review", "Fix rank overflow on rapid drags", {
    assigneeId: "jonas",
    priority: "urgent",
    dueOffsetDays: 1,
    description: "Rebalance when midpoint ranks exceed 255 bytes.",
    labels: ["Bug"],
  });
  seedTask(opsId, "Done", "Kickoff and scope lock", {
    assigneeId: "alex",
    priority: "medium",
    dueOffsetDays: -3,
  });
  seedTask("prj_web", "To do", "Refresh landing page hero", {
    assigneeId: "priya",
    priority: "medium",
    dueOffsetDays: 7,
    labels: ["Design"],
  });

  state.seq = seq + 100;
  // Activity seq remains authoritative for realtime; seed projects start at 0.
  return state;
}

/* ---------------- backend ---------------- */

export class MockProjectsBackend {
  private readonly host: MockProjectsHost;
  private readonly state: MockProjectsState;

  constructor(host: MockProjectsHost, state: MockProjectsState) {
    this.host = host;
    this.state = state;
  }

  private now(): number {
    return this.host.nowMs();
  }

  private iso(): string {
    return nowIso(this.now());
  }

  private id(prefix: string): string {
    return this.host.nextId(prefix);
  }

  private commit(): void {
    this.host.persist();
  }

  private caller(): string {
    return this.host.currentUserId();
  }

  /* ---- access control ---- */

  private projectAccess(projectId: string, userId: string) {
    const project = this.state.projects[projectId];
    if (!project || project.deletedAt) {
      throw notFound("project_not_found", "Project not found");
    }
    const members = this.state.members[projectId] ?? [];
    const explicit = members.find((m) => m.userId === userId)?.role ?? null;
    const isAdmin = this.host.isWorkspaceAdmin(project.workspaceId, userId);
    const isMember = this.host.isWorkspaceMember(project.workspaceId, userId);
    const perms = permissionsFor({
      visibility: project.visibility,
      role: explicit,
      isWorkspaceMember: isMember,
      isWorkspaceAdmin: isAdmin,
      archived: project.status === "archived",
    });
    if (!perms.view) throw notFound("project_not_found", "Project not found");
    return { project, perms, role: explicit, isAdmin };
  }

  private requirePerm(
    projectId: string,
    userId: string,
    action: keyof Pick<
      ReturnType<typeof permissionsFor>,
      | "editTasks"
      | "manageSections"
      | "manageProject"
      | "manageMembers"
      | "deleteProject"
      | "comment"
    >,
  ) {
    const access = this.projectAccess(projectId, userId);
    if (!access.perms[action]) {
      throw pmError("project_permission_denied", "You do not have permission to do that", {
        code: "permission_denied",
      });
    }
    return access;
  }

  private taskContext(taskId: string, userId: string) {
    const task = this.state.tasks[taskId];
    if (!task) throw notFound("task_not_found", "Task not found");
    const access = this.projectAccess(task.projectId, userId);
    if (task.deletedAt) throw notFound("task_not_found", "Task not found");
    return { task, ...access };
  }

  private memberFor(projectId: string, userId: string): ProjectMember {
    const user = this.host.getUser(userId);
    return {
      projectId,
      userId,
      role: "editor",
      displayName: user?.displayName ?? userId,
      handle: user?.handle ?? userId,
      joinedAt: this.iso(),
      ...(user?.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    };
  }

  /* ---- idempotency ---- */

  private idem<T>(method: string, requestId: string | undefined, fn: () => T): T {
    const userId = this.caller();
    const key = `${method}:${userId}:${requireRequestId(requestId)}`;
    if (key in this.state.idempotency) {
      return clone(this.state.idempotency[key]) as T;
    }
    const result = fn();
    this.state.idempotency[key] = clone(result);
    return result;
  }

  /* ---- events + notifications ---- */

  private emit(project: Project, type: ProjectEvent["type"], payload: Partial<ProjectEvent>): ProjectEvent {
    project.activitySeq += 1;
    const event: ProjectEvent = {
      version: 1,
      projectId: project.id,
      seq: project.activitySeq,
      type,
      sentAtMs: this.now(),
      ...payload,
    };
    const log = (this.state.events[project.id] ??= []);
    log.push(clone(event));
    if (log.length > 1000) log.splice(0, log.length - 1000);
    this.host.publishProject(clone(event));
    return event;
  }

  private notify(
    project: Project,
    kind: Notification["kind"],
    recipientIds: Iterable<string>,
    actorId: string,
    taskId?: string,
    commentId?: string,
  ): void {
    const workspaceId = project.workspaceId;
    const unique = new Set<string>();
    for (const id of recipientIds) {
      if (id && id !== actorId) unique.add(id);
    }
    for (const recipient of unique) {
      if (!this.host.isWorkspaceMember(workspaceId, recipient)) continue;
      // Dedupe consecutive identical notification within one mutation.
      const existing = Object.values(this.state.notifications).find(
        (n) =>
          n.userId === recipient &&
          n.kind === kind &&
          n.taskId === taskId &&
          n.actorId === actorId &&
          n.createdAt === this.pendingNotificationIso(),
      );
      if (existing) continue;
      const notif: Notification = {
        id: this.id("ntf"),
        userId: recipient,
        workspaceId,
        kind,
        projectId: project.id,
        ...(taskId ? { taskId } : {}),
        ...(commentId ? { commentId } : {}),
        actorId,
        createdAt: this.iso(),
        version: 1,
      };
      this.state.notifications[notif.id] = notif;
      this.host.publishUser(recipient, {
        type: "notification_summary",
        notificationSummary: { unreadCount: this.unreadCountFor(recipient) },
      });
    }
  }

  private pendingNotificationIso(): string {
    return this.iso();
  }

  private unreadCountFor(userId: string): number {
    return Object.values(this.state.notifications).filter(
      (n) => n.userId === userId && !n.readAt,
    ).length;
  }

  /* ---- mappers ---- */

  private projectView(project: Project, userId: string): Project {
    const members = this.state.members[project.id] ?? [];
    const explicit = members.find((m) => m.userId === userId)?.role ?? null;
    const isAdmin = this.host.isWorkspaceAdmin(project.workspaceId, userId);
    const perms = permissionsFor({
      visibility: project.visibility,
      role: explicit,
      isWorkspaceMember: this.host.isWorkspaceMember(project.workspaceId, userId),
      isWorkspaceAdmin: isAdmin,
      archived: project.status === "archived",
    });
    const lead = this.host.getUser(project.leadId);
    const openTaskCount = Object.values(this.state.tasks).filter(
      (t) => t.projectId === project.id && !t.deletedAt && !t.completedAt,
    ).length;
    return {
      ...clone(project),
      callerPermissions: perms,
      openTaskCount,
      memberCount: members.length,
      ...(lead ? { leadName: lead.displayName, leadHandle: lead.handle } : {}),
    };
  }

  private taskView(task: Task, userId: string): TaskSummary {
    const project = this.state.projects[task.projectId];
    const extra = this.state.extras[task.id];
    const labelIds = new Set(task.labelIds ?? []);
    const labels = Object.values(this.state.labels)
      .filter((l) => l.projectId === task.projectId && labelIds.has(l.id))
      .map((l) => clone(l));
    const checklist = extra?.checklist ?? [];
    const comments = Object.values(this.state.comments).filter(
      (c) => c.taskId === task.id && !c.deletedAt,
    );
    const links = extra?.links ?? [];
    const attachments = extra?.attachmentIds ?? [];
    return {
      ...clone(task),
      projectKey: project?.key,
      taskRef: project ? formatTaskKey(project.key, task.number) : undefined,
      labels,
      checklistTotal: checklist.length,
      checklistDone: checklist.filter((i) => i.done).length,
      commentCount: comments.length,
      attachmentCount: attachments.length,
      linkCount: links.length,
      watching: extra?.watchers.includes(userId) ?? false,
      watcherCount: extra?.watchers.length ?? 0,
    };
  }

  private sectionView(section: ProjectSection): ProjectSection {
    return clone(section);
  }

  private memberView(member: ProjectMember): ProjectMember {
    const user = this.host.getUser(member.userId);
    return {
      ...clone(member),
      displayName: member.displayName ?? user?.displayName ?? member.userId,
      handle: member.handle ?? user?.handle ?? member.userId,
      ...(user?.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    };
  }

  private visibleProjects(userId: string): Project[] {
    return Object.values(this.state.projects)
      .filter((p) => !p.deletedAt)
      .filter((p) => {
        try {
          this.projectAccess(p.id, userId);
          return true;
        } catch {
          return false;
        }
      });
  }

  private validateAssignee(project: Project, assigneeId: string): void {
    if (!this.host.isWorkspaceMember(project.workspaceId, assigneeId)) {
      throw invalid("invalid_assignee", "Assignee is not a workspace member", "assigneeId");
    }
    if (project.visibility === "private") {
      const isMember = (this.state.members[project.id] ?? []).some((m) => m.userId === assigneeId);
      const isAdmin = this.host.isWorkspaceAdmin(project.workspaceId, assigneeId);
      if (!isMember && !isAdmin) {
        throw invalid("invalid_assignee", "Assignee cannot view this project", "assigneeId");
      }
    }
  }

  private validateLabels(projectId: string, labelIds: readonly string[]): void {
    const countError = validateTaskLabelCount(labelIds);
    if (countError) throw invalid("too_many_labels", countError, "labelIds", 5);
    const valid = new Set(
      Object.values(this.state.labels)
        .filter((l) => l.projectId === projectId)
        .map((l) => l.id),
    );
    for (const id of labelIds) {
      if (!valid.has(id)) throw invalid("invalid_labels", "Unknown label", "labelIds");
    }
  }

  private validateTaskSection(projectId: string, sectionId: string): ProjectSection {
    const section = this.state.sections[sectionId];
    if (!section || section.projectId !== projectId) {
      throw notFound("section_not_found", "Section not found");
    }
    return section;
  }

  private sortedSections(projectId: string): ProjectSection[] {
    return Object.values(this.state.sections)
      .filter((s) => s.projectId === projectId)
      .sort(compareRank);
  }

  private sortedTasksInSection(sectionId: string): Task[] {
    return Object.values(this.state.tasks)
      .filter((t) => t.sectionId === sectionId && !t.deletedAt)
      .sort(compareRank);
  }

  private taskDetailView(task: Task, userId: string, access: ReturnType<MockProjectsBackend["projectAccess"]>): TaskDetail {
    const extra = this.state.extras[task.id] ?? {
      checklist: [],
      links: [],
      attachmentIds: [],
      watchers: [],
    };
    const summary = this.taskView(task, userId);
    const links = this.resolveLinks(extra.links, userId);
    const attachments: TaskAttachment[] = [];
    for (const attachmentId of extra.attachmentIds) {
      const info = this.host.getAttachment(attachmentId);
      if (!info) continue;
      const bindingOwner = this.state.attachmentBindings[attachmentId];
      if (bindingOwner && bindingOwner !== task.id) continue;
      attachments.push({
        id: `${attachmentId}:${task.id}`,
        taskId: task.id,
        attachmentId,
        filename: info.filename,
        mimeType: info.contentType,
        sizeBytes: info.size,
        url: info.downloadUrl,
        addedBy: info.ownerId,
        createdAt: task.createdAt,
        createdBy: info.ownerId,
      });
    }
    const commentCount = Object.values(this.state.comments).filter(
      (c) => c.taskId === task.id && !c.deletedAt,
    ).length;
    return {
      ...summary,
      labels: summary.labels ?? [],
      checklist: clone(extra.checklist).sort(compareRank),
      links,
      attachments,
      watching: extra.watchers.includes(userId),
      watcherCount: extra.watchers.length,
      commentCount,
      callerPermissions: access.perms,
    };
  }

  private resolveLinks(links: readonly TaskLink[], userId: string): TaskLink[] {
    return links.map((link) => {
      const resolved = this.host.resolveLinkTarget(link.kind, link.refId ?? link.url ?? "", userId);
      return {
        ...clone(link),
        accessible: resolved.accessible,
        ...(resolved.accessible && resolved.title ? { title: resolved.title } : {}),
        ...(resolved.accessible && resolved.snippet ? { snippet: resolved.snippet } : {}),
      };
    });
  }

  /* ================= projects ================= */

  createProject(req: CreateProjectRequest): Project {
    const userId = this.caller();
    return this.idem("createProject", req.clientRequestId, () => {
      if (!this.host.isWorkspaceMember(req.workspaceId, userId)) {
        throw notFound("workspace_not_found", "Workspace not found");
      }
      const nameError = validateProjectName(req.name);
      if (nameError) throw invalid("invalid_project_name", nameError, "name", PROJECT_NAME_MAX);
      const description = req.descriptionMarkdown ?? "";
      const descError = validateProjectDescription(description);
      if (descError) throw invalid("invalid_description", descError, "descriptionMarkdown", PROJECT_DESCRIPTION_MAX_BYTES);
      const visibility = req.visibility ?? "workspace";
      const visError = validateVisibility(visibility);
      if (visError) throw invalid("invalid_visibility", visError, "visibility");

      const existing = Object.values(this.state.projects).filter(
        (p) => p.workspaceId === req.workspaceId && !p.deletedAt,
      );
      if (existing.length >= PROJECTS_PER_WORKSPACE_MAX) {
        throw pmError("project_limit_reached", "Project limit reached", { limit: PROJECTS_PER_WORKSPACE_MAX });
      }
      let key: string;
      if (req.key && req.key.trim() !== "") {
        key = req.key.trim();
        const keyError = validateProjectKey(key);
        if (keyError) throw invalid("invalid_project_key", keyError, "key", PROJECT_KEY_MAX);
      } else {
        const base = deriveProjectKey(trimNfc(req.name));
        key = base;
        let suffix = 1;
        while (
          existing.some((p) => p.key.toUpperCase() === key.toUpperCase()) ||
          Object.values(this.state.projects).some(
            (p) => p.workspaceId === req.workspaceId && !p.deletedAt && p.key.toUpperCase() === key.toUpperCase(),
          )
        ) {
          const digits = String(suffix).padStart(Math.max(1, 6 - base.length), "0");
          key = `${base.slice(0, Math.max(1, 6 - digits.length))}${suffix}`;
          if (key.length > 6) key = key.slice(0, 6);
          suffix += 1;
          if (suffix > 999) {
            key = `P${String(suffix).padStart(5, "0")}`.slice(0, 6);
            break;
          }
          void digits;
        }
      }
      if (existing.some((p) => p.key.toUpperCase() === key.toUpperCase())) {
        throw pmError("project_key_exists", "A project with this key already exists");
      }
      const now = this.iso();
      const projectId = this.id("prj");
      const project: Project = {
        id: projectId,
        workspaceId: req.workspaceId,
        key,
        name: trimNfc(req.name),
        descriptionMarkdown: description,
        visibility,
        leadId: userId,
        status: "active",
        version: 1,
        activitySeq: 0,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      };
      this.state.projects[projectId] = project;
      const creator = this.host.getUser(userId);
      this.state.members[projectId] = [
        {
          projectId,
          userId,
          role: "lead",
          displayName: creator?.displayName ?? userId,
          handle: creator?.handle ?? userId,
          joinedAt: now,
          ...(creator?.avatarUrl ? { avatarUrl: creator.avatarUrl } : {}),
        },
      ];
      let lastRank: string | null = null;
      for (const spec of DEFAULT_SECTION_NAMES) {
        const sectionId = this.id("sec");
        lastRank = rankAfter(lastRank);
        this.state.sections[sectionId] = {
          id: sectionId,
          projectId,
          name: spec.name,
          kind: spec.kind,
          rank: lastRank,
          version: 1,
          createdAt: now,
          updatedAt: now,
        };
      }
      this.state.events[projectId] = [];
      this.state.nextTaskNumber[projectId] = 0;
      if (visibility === "private") {
        // creator already has access
      }
      this.commit();
      return this.projectView(project, userId);
    });
  }

  getProject(req: GetProjectRequest): ProjectView {
    const userId = this.caller();
    const access = this.projectAccess(req.projectId, userId);
    const project = access.project;
    const sections = this.sortedSections(project.id).map((s) => this.sectionView(s));
    const labels = Object.values(this.state.labels)
      .filter((l) => l.projectId === project.id)
      .map((l) => clone(l));
    const members = (this.state.members[project.id] ?? []).map((m) => this.memberView(m));
    const unread = Object.values(this.state.notifications).filter(
      (n) => n.userId === userId && n.projectId === project.id && !n.readAt,
    ).length;
    return {
      project: this.projectView(project, userId),
      callerPermissions: access.perms,
      sections,
      labels,
      members,
      activitySeq: project.activitySeq,
      unreadNotificationCount: unread,
    };
  }

  listProjects(req: ListProjectsRequest): ListProjectsResponse {
    const userId = this.caller();
    const limit = clampLimit(req.limit, 25, 100);
    const offset = parseCursorOffset(req.cursor);
    let projects = this.visibleProjects(userId)
      .filter((p) => p.workspaceId === req.workspaceId)
      .filter((p) => (req.includeArchived ? true : p.status === "active"));
    projects = projects.sort((a, b) => {
      if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
      return a.id < b.id ? -1 : 1;
    });
    const page = projects.slice(offset, offset + limit);
    const nextCursor = offset + page.length < projects.length ? `o:${offset + page.length}` : undefined;
    return {
      projects: page.map((p) => this.projectView(p, userId)),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  updateProject(req: UpdateProjectRequest): Project {
    const userId = this.caller();
    return this.idem("updateProject", req.clientRequestId, () => {
      const { project } = this.projectAccess(req.projectId, userId);
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (req.visibility !== undefined && req.visibility !== project.visibility) {
        this.requirePerm(project.id, userId, "deleteProject");
      } else {
        this.requirePerm(project.id, userId, "manageProject");
      }
      if (req.name !== undefined) {
        const err = validateProjectName(req.name);
        if (err) throw invalid("invalid_project_name", err, "name", PROJECT_NAME_MAX);
      }
      if (req.descriptionMarkdown !== undefined) {
        const err = validateProjectDescription(req.descriptionMarkdown);
        if (err) throw invalid("invalid_description", err, "descriptionMarkdown", PROJECT_DESCRIPTION_MAX_BYTES);
      }
      if (req.visibility !== undefined) {
        const err = validateVisibility(req.visibility);
        if (err) throw invalid("invalid_visibility", err, "visibility");
      }
      if (req.leadId !== undefined && req.leadId !== project.leadId) {
        const leadId = req.leadId;
        if (!this.host.isWorkspaceMember(project.workspaceId, leadId)) {
          throw invalid("invalid_lead", "Lead must be a workspace member", "leadId");
        }
        if (project.visibility === "private" && !(this.state.members[project.id] ?? []).some((m) => m.userId === leadId)) {
          throw invalid("invalid_lead", "Lead must be a project member", "leadId");
        }
        const members = (this.state.members[project.id] ??= []);
        const existing = members.find((m) => m.userId === leadId);
        if (existing) {
          existing.role = "lead";
        } else {
          members.push({ ...this.memberFor(project.id, leadId), role: "lead" });
        }
        const oldLead = members.find((m) => m.userId === project.leadId);
        if (oldLead && oldLead.role === "lead" && project.leadId !== leadId) {
          oldLead.role = "editor";
        }
        project.leadId = leadId;
        // Ensure at least one lead remains.
        if (!members.some((m) => m.role === "lead")) {
          const current = members.find((m) => m.userId === userId);
          if (current) current.role = "lead";
          else members.push({ ...this.memberFor(project.id, userId), role: "lead" });
        }
      }
      if (req.name !== undefined) project.name = trimNfc(req.name);
      if (req.descriptionMarkdown !== undefined) project.descriptionMarkdown = req.descriptionMarkdown;
      if (req.visibility !== undefined) project.visibility = req.visibility;
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", { project: clone(this.projectView(project, userId)) });
      this.commit();
      return this.projectView(project, userId);
    });
  }

  archiveProject(req: ArchiveProjectRequest): Project {
    const userId = this.caller();
    return this.idem("archiveProject", req.clientRequestId, () => {
      const { project } = this.requirePerm(req.projectId, userId, "manageProject");
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (project.status !== "archived") {
        project.status = "archived";
        project.archivedAt = this.iso();
        project.version += 1;
        project.updatedAt = project.archivedAt;
        this.emit(project, "project_updated", { project: this.projectView(project, userId) });
        this.commit();
      }
      return this.projectView(project, userId);
    });
  }

  unarchiveProject(req: ArchiveProjectRequest): Project {
    const userId = this.caller();
    return this.idem("unarchiveProject", req.clientRequestId, () => {
      const { project } = this.projectAccess(req.projectId, userId);
      const isLead =
        (this.state.members[project.id] ?? []).some((m) => m.userId === userId && m.role === "lead") ||
        this.host.isWorkspaceAdmin(project.workspaceId, userId);
      if (!isLead) {
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
      }
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (project.status !== "active") {
        project.status = "active";
        project.archivedAt = undefined;
        project.version += 1;
        project.updatedAt = this.iso();
        this.emit(project, "project_updated", { project: this.projectView(project, userId) });
        this.commit();
      }
      return this.projectView(project, userId);
    });
  }

  deleteProject(req: DeleteProjectRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("deleteProject", req.clientRequestId, () => {
      const { project, perms } = this.requirePerm(req.projectId, userId, "deleteProject");
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (req.confirmKey !== project.key) {
        throw pmError("invalid_confirm_key", "Type the project key to confirm", {
          field: "confirmKey",
        });
      }
      if (project.deletedAt) return {};
      project.deletedAt = this.iso();
      project.updatedAt = project.deletedAt;
      project.version += 1;
      this.emit(project, "project_deleted", { project: this.projectView(project, userId) });
      const members = this.state.members[project.id] ?? [];
      if (project.visibility === "private") {
        for (const member of members) {
          this.host.publishUser(member.userId, {
            type: "project_access_changed",
            projectAccessChanged: {
              projectId: project.id,
              workspaceId: project.workspaceId,
              access: "revoked",
              reason: "project_deleted",
            },
          });
        }
      }
      void perms;
      this.commit();
      return {};
    });
  }

  joinProject(req: JoinProjectRequest): ProjectMember {
    const userId = this.caller();
    return this.idem("joinProject", req.clientRequestId, () => {
      const project = this.state.projects[req.projectId];
      if (!project || project.deletedAt) throw notFound("project_not_found", "Project not found");
      // Join is only allowed on visible WORKSPACE projects.
      const access = this.projectAccess(req.projectId, userId);
      if (project.visibility !== "workspace" || project.status === "archived") {
        throw pmError("project_permission_denied", "Cannot join this project", {
          code: "permission_denied",
        });
      }
      const members = (this.state.members[project.id] ??= []);
      const existing = members.find((m) => m.userId === userId);
      if (existing) return this.memberView(existing);
      if (members.length >= PROJECT_MEMBERS_MAX) {
        throw pmError("member_limit_reached", "Member limit reached", { limit: PROJECT_MEMBERS_MAX });
      }
      const member = this.memberFor(project.id, userId);
      member.role = "editor";
      members.push(member);
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", { project: this.projectView(project, userId) });
      this.host.publishUser(userId, {
        type: "project_access_changed",
        projectAccessChanged: {
          projectId: project.id,
          workspaceId: project.workspaceId,
          access: "granted",
          reason: "membership",
        },
      });
      void access;
      this.commit();
      return this.memberView(member);
    });
  }

  listProjectMembers(req: ListProjectMembersRequest): ListProjectMembersResponse {
    const userId = this.caller();
    this.projectAccess(req.projectId, userId);
    return {
      members: (this.state.members[req.projectId] ?? []).map((m) => this.memberView(m)),
    };
  }

  setProjectMember(req: SetProjectMemberRequest): ProjectMember {
    const userId = this.caller();
    return this.idem("setProjectMember", req.clientRequestId, () => {
      const access = this.requirePerm(req.projectId, userId, "manageMembers");
      const project = access.project;
      if (!["viewer", "editor", "lead"].includes(req.role)) {
        throw invalid("invalid_role", "Invalid project role", "role");
      }
      if (!this.host.isWorkspaceMember(project.workspaceId, req.userId)) {
        throw pmError("not_workspace_member", "User is not a workspace member");
      }
      if (project.visibility === "private" && !this.host.isWorkspaceMember(project.workspaceId, req.userId)) {
        throw pmError("not_workspace_member", "User is not a workspace member");
      }
      const members = (this.state.members[project.id] ??= []);
      const existing = members.find((m) => m.userId === req.userId);
      const membership: MembershipState[] = members.map((m) => ({ userId: m.userId, role: m.role }));
      const check = validateLeadRetention(membership, req.userId, req.role, access.isAdmin);
      if (!check.ok) throw pmError("last_lead_required", "At least one project lead is required");
      if (members.length >= PROJECT_MEMBERS_MAX && !existing) {
        throw pmError("member_limit_reached", "Member limit reached", { limit: PROJECT_MEMBERS_MAX });
      }
      let member: ProjectMember;
      const previousRole = existing?.role ?? null;
      if (existing) {
        existing.role = req.role;
        member = existing;
      } else {
        member = { ...this.memberFor(project.id, req.userId), role: req.role };
        members.push(member);
      }
      if (req.role === "lead" && project.leadId === req.userId) {
        // already lead
      } else if (previousRole === "lead" && req.role !== "lead" && project.leadId === req.userId) {
        const nextLead = members.find((m) => m.role === "lead") ?? members.find((m) => m.userId === userId);
        if (nextLead) project.leadId = nextLead.userId;
      }
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", { project: this.projectView(project, userId) });
      if (previousRole !== req.role) {
        this.host.publishUser(req.userId, {
          type: "project_access_changed",
          projectAccessChanged: {
            projectId: project.id,
            workspaceId: project.workspaceId,
            access: "granted",
            reason: "membership",
          },
        });
      }
      this.commit();
      return this.memberView(member);
    });
  }

  removeProjectMember(req: RemoveProjectMemberRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("removeProjectMember", req.clientRequestId, () => {
      const access = this.requirePerm(req.projectId, userId, "manageMembers");
      const project = access.project;
      const members = (this.state.members[project.id] ??= []);
      const target = members.find((m) => m.userId === req.userId);
      if (!target) return {};
      const membership: MembershipState[] = members.map((m) => ({ userId: m.userId, role: m.role }));
      const check = validateLeadRetention(membership, req.userId, null, access.isAdmin);
      if (!check.ok) throw pmError("last_lead_required", "At least one project lead is required");
      this.state.members[project.id] = members.filter((m) => m.userId !== req.userId);
      if (project.leadId === req.userId) {
        const nextLead = this.state.members[project.id].find((m) => m.role === "lead");
        if (nextLead) project.leadId = nextLead.userId;
      }
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", { project: this.projectView(project, userId) });
      if (project.visibility === "private") {
        this.host.publishUser(req.userId, {
          type: "project_access_changed",
          projectAccessChanged: {
            projectId: project.id,
            workspaceId: project.workspaceId,
            access: "revoked",
            reason: "membership",
          },
        });
      }
      this.commit();
      return {};
    });
  }

  /* ================= sections & labels ================= */

  createSection(req: CreateSectionRequest): ProjectSection {
    const userId = this.caller();
    return this.idem("createSection", req.clientRequestId, () => {
      const { project } = this.requirePerm(req.projectId, userId, "manageSections");
      const nameError = validateSectionName(req.name);
      if (nameError) throw invalid("invalid_section_name", nameError, "name", SECTION_NAME_MAX);
      const kindError = validateSectionKind(req.kind);
      if (kindError) throw invalid("invalid_section_kind", kindError, "kind");
      const sections = this.sortedSections(project.id);
      if (sections.length >= PROJECT_SECTIONS_MAX) {
        throw pmError("section_limit_reached", "Section limit reached", { limit: PROJECT_SECTIONS_MAX });
      }
      const name = trimNfc(req.name);
      if (sections.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
        throw pmError("section_name_exists", "Section name already exists", { field: "name" });
      }
      const afterId = req.afterSectionId ?? null;
      let rank: string;
      if (afterId && !sections.some((s) => s.id === afterId)) {
        throw pmError("conflict", "Anchor section vanished", { retryable: true });
      }
      const ordered = sections.map((s) => ({ id: s.id, rank: s.rank }));
      if (afterId === null) {
        const first = ordered[0]?.rank ?? null;
        rank = rankForPlacement(ordered, "", null) ?? rankAfter(null);
        void first;
      } else {
        const idx = ordered.findIndex((s) => s.id === afterId);
        const prev = idx >= 0 ? ordered[idx].rank : null;
        const next = idx >= 0 && idx + 1 < ordered.length ? ordered[idx + 1].rank : null;
        try {
          rank = rankForPlacement(ordered, "", afterId) ?? rankAfter(prev);
        } catch {
          const seq = [...sections];
          const insertAt = idx + 1;
          const placeholder = { id: "__new__", kind: "todo" as const };
          const rebalancedOrder = [
            ...seq.slice(0, insertAt).map((s) => s.id),
            placeholder.id,
            ...seq.slice(insertAt).map((s) => s.id),
          ];
          const map = rebalanceRanks(rebalancedOrder);
          for (const s of seq) {
            s.rank = map[s.id];
            s.version += 1;
            s.updatedAt = this.iso();
          }
          rank = map.__new__;
        }
        void next;
      }
      const now = this.iso();
      const section: ProjectSection = {
        id: this.id("sec"),
        projectId: project.id,
        name,
        kind: req.kind,
        rank,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.sections[section.id] = section;
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "section_created", { section: this.sectionView(section) });
      this.commit();
      return this.sectionView(section);
    });
  }

  private sectionWithAccess(sectionId: string, userId: string) {
    const section = this.state.sections[sectionId];
    if (!section) throw notFound("section_not_found", "Section not found");
    const access = this.requirePerm(section.projectId, userId, "manageSections");
    return { section, ...access };
  }

  updateSection(req: UpdateSectionRequest): ProjectSection {
    const userId = this.caller();
    return this.idem("updateSection", req.clientRequestId, () => {
      const { section, project } = this.sectionWithAccess(req.sectionId, userId);
      if (req.baseVersion !== section.version) {
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: section.version,
        });
      }
      if (req.name !== undefined) {
        const nameError = validateSectionName(req.name);
        if (nameError) throw invalid("invalid_section_name", nameError, "name", SECTION_NAME_MAX);
        const name = trimNfc(req.name);
        const clash = this.sortedSections(project.id).some(
          (s) => s.id !== section.id && s.name.toLowerCase() === name.toLowerCase(),
        );
        if (clash) throw pmError("section_name_exists", "Section name already exists", { field: "name" });
        section.name = name;
      }
      if (req.kind !== undefined && req.kind !== section.kind) {
        const kindError = validateSectionKind(req.kind);
        if (kindError) throw invalid("invalid_section_kind", kindError, "kind");
        const sameKind = this.sortedSections(project.id).filter(
          (s) => s.id !== section.id && s.kind === section.kind,
        );
        if (sameKind.length === 0) {
          throw pmError("last_section_required", "Each kind must keep at least one section");
        }
        section.kind = req.kind;
        // Completion is derived from section kind; update tasks in section.
        for (const task of this.sortedTasksInSection(section.id)) {
          if (req.kind === "done" && !task.completedAt) {
            task.completedAt = this.iso();
            task.version += 1;
            task.updatedAt = this.iso();
          } else if (req.kind !== "done" && task.completedAt) {
            task.completedAt = null;
            task.version += 1;
            task.updatedAt = this.iso();
          }
        }
      }
      section.version += 1;
      section.updatedAt = this.iso();
      project.version += 1;
      project.updatedAt = section.updatedAt;
      this.emit(project, "section_updated", { section: this.sectionView(section) });
      this.commit();
      return this.sectionView(section);
    });
  }

  moveSection(req: MoveSectionRequest): ProjectSection {
    const userId = this.caller();
    return this.idem("moveSection", req.clientRequestId, () => {
      const { section, project } = this.sectionWithAccess(req.sectionId, userId);
      if (req.baseVersion !== section.version) {
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: section.version,
        });
      }
      const sections = this.sortedSections(project.id);
      const afterId = req.afterSectionId ? req.afterSectionId : null;
      const plan = planSectionMove(sections, section.id, afterId, req.baseVersion);
      if (!plan.ok) {
        if (plan.reason === "anchor_not_found") {
          throw pmError("conflict", "Anchor section vanished", { retryable: true });
        }
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: plan.currentRevision,
        });
      }
      if (plan.rebalance) {
        for (const s of sections) {
          if (s.id === section.id) continue;
          if (plan.rebalance[s.id]) s.rank = plan.rebalance[s.id];
        }
      }
      section.rank = plan.rank;
      section.version += 1;
      section.updatedAt = this.iso();
      project.version += 1;
      project.updatedAt = section.updatedAt;
      this.emit(project, "section_updated", { section: this.sectionView(section) });
      this.commit();
      return this.sectionView(section);
    });
  }

  deleteSection(req: DeleteSectionRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("deleteSection", req.clientRequestId, () => {
      const { section, project } = this.sectionWithAccess(req.sectionId, userId);
      if (req.baseVersion !== section.version) {
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: section.version,
        });
      }
      const sections = this.sortedSections(project.id);
      const tasks = Object.values(this.state.tasks).filter((t) => t.projectId === project.id && !t.deletedAt);
      const targetId = req.targetSectionId || null;
      const check = checkSectionDelete(sections, tasks, section.id, targetId);
      if (!check.ok) {
        if (check.reason === "last_section_required") {
          throw pmError("last_section_required", "Each kind must keep at least one section");
        }
        if (check.reason === "section_not_empty") {
          throw pmError("section_not_empty", "Choose a section for the remaining tasks", {
            field: "targetSectionId",
          });
        }
        if (check.reason === "section_not_found") {
          throw notFound("section_not_found", "Section not found");
        }
        throw invalid("invalid_target_section", "Invalid target section", "targetSectionId");
      }
      const target = targetId ? this.state.sections[targetId] : null;
      if (target) {
        const existing = this.sortedTasksInSection(target.id);
        let lastRank: string | null = existing.at(-1)?.rank ?? null;
        for (const task of this.sortedTasksInSection(section.id)) {
          lastRank = rankAfter(lastRank);
          task.sectionId = target.id;
          task.rank = lastRank;
          task.version += 1;
          task.updatedAt = this.iso();
          const shouldComplete = target.kind === "done";
          const wasComplete = !!task.completedAt;
          if (shouldComplete && !wasComplete) task.completedAt = this.iso();
          if (!shouldComplete && wasComplete) task.completedAt = null;
          this.emit(project, "task_moved", { task: this.taskView(task, userId) });
        }
      }
      delete this.state.sections[section.id];
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "section_deleted", {
        sectionDeleted: {
          id: section.id,
          projectId: project.id,
          version: section.version + 1,
          ...(targetId ? { targetSectionId: targetId } : {}),
        },
      });
      this.commit();
      return {};
    });
  }

  createLabel(req: CreateLabelRequest): Label {
    const userId = this.caller();
    return this.idem("createLabel", req.clientRequestId, () => {
      const { project } = this.requirePerm(req.projectId, userId, "manageSections");
      const nameError = validateLabelName(req.name);
      if (nameError) throw invalid("invalid_label_name", nameError, "name", LABEL_NAME_MAX);
      const toneError = validateLabelTone(req.tone ?? "neutral");
      if (toneError) throw invalid("invalid_label_tone", toneError, "tone");
      const labels = Object.values(this.state.labels).filter((l) => l.projectId === project.id);
      if (labels.length >= PROJECT_LABELS_MAX) {
        throw pmError("label_limit_reached", "Label limit reached", { limit: PROJECT_LABELS_MAX });
      }
      const name = trimNfc(req.name);
      if (labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) {
        throw pmError("label_name_exists", "Label name already exists", { field: "name" });
      }
      const now = this.iso();
      const label: Label = {
        id: this.id("lbl"),
        projectId: project.id,
        name,
        tone: req.tone ?? "neutral",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.labels[label.id] = label;
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "label_created", { label: clone(label) });
      this.commit();
      return clone(label);
    });
  }

  private labelWithAccess(labelId: string, userId: string) {
    const label = this.state.labels[labelId];
    if (!label) throw notFound("label_not_found", "Label not found");
    const access = this.requirePerm(label.projectId, userId, "manageSections");
    return { label, ...access };
  }

  updateLabel(req: UpdateLabelRequest): Label {
    const userId = this.caller();
    return this.idem("updateLabel", req.clientRequestId, () => {
      const { label, project } = this.labelWithAccess(req.labelId, userId);
      if (req.baseVersion !== label.version) {
        throw pmError("version_conflict", "Label changed on another device", {
          code: "failed_precondition",
          currentRevision: label.version,
        });
      }
      if (req.name !== undefined) {
        const nameError = validateLabelName(req.name);
        if (nameError) throw invalid("invalid_label_name", nameError, "name", LABEL_NAME_MAX);
        const name = trimNfc(req.name);
        const clash = Object.values(this.state.labels).some(
          (l) => l.projectId === label.projectId && l.id !== label.id && l.name.toLowerCase() === name.toLowerCase(),
        );
        if (clash) throw pmError("label_name_exists", "Label name already exists", { field: "name" });
        label.name = name;
      }
      if (req.tone !== undefined) {
        const toneError = validateLabelTone(req.tone);
        if (toneError) throw invalid("invalid_label_tone", toneError, "tone");
        label.tone = req.tone;
      }
      label.version += 1;
      label.updatedAt = this.iso();
      project.version += 1;
      project.updatedAt = label.updatedAt;
      this.emit(project, "label_updated", { label: clone(label) });
      this.commit();
      return clone(label);
    });
  }

  deleteLabel(req: DeleteLabelRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("deleteLabel", req.clientRequestId, () => {
      const { label, project } = this.labelWithAccess(req.labelId, userId);
      delete this.state.labels[label.id];
      let touched = false;
      for (const task of Object.values(this.state.tasks)) {
        if (task.projectId !== project.id || !task.labelIds.includes(label.id)) continue;
        task.labelIds = task.labelIds.filter((id) => id !== label.id);
        task.version += 1;
        task.updatedAt = this.iso();
        touched = true;
        this.emit(project, "task_updated", { task: this.taskView(task, userId) });
      }
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "label_deleted", {
        labelDeleted: { id: label.id, projectId: project.id, version: label.version + 1 },
      });
      void touched;
      this.commit();
      return {};
    });
  }

  /* ================= tasks ================= */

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
      if (err) throw invalid("invalid_task_title", err, "title", TASK_TITLE_MAX);
    }
    if (input.descriptionMarkdown !== undefined) {
      const err = validateTaskDescription(input.descriptionMarkdown);
      if (err) throw invalid("invalid_task_description", err, "descriptionMarkdown", TASK_DESCRIPTION_MAX_BYTES);
    }
    if (input.priority !== undefined) {
      const err = validatePriority(input.priority);
      if (err) throw invalid("invalid_priority", err, "priority");
    }
    if (input.dueDate !== undefined) {
      const err = validateDueDate(input.dueDate);
      if (err) throw invalid("invalid_due_date", err, "dueDate");
    }
    if (input.assigneeId !== undefined && input.assigneeId !== null && input.assigneeId !== "") {
      this.validateAssignee(project, input.assigneeId);
    }
    if (input.labelIds !== undefined) {
      this.validateLabels(project.id, input.labelIds);
    }
  }

  createTask(req: CreateTaskRequest): Task {
    const userId = this.caller();
    return this.idem("createTask", req.clientRequestId, () => {
      const { project, perms } = this.requirePerm(req.projectId, userId, "editTasks");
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
        throw pmError("task_limit_reached", "Task limit reached", { limit: TASKS_PER_PROJECT_MAX });
      }
      let section: ProjectSection | undefined;
      if (req.sectionId && req.sectionId.trim() !== "") {
        section = this.validateTaskSection(project.id, req.sectionId);
      } else {
        const sections = this.sortedSections(project.id);
        section = sections.find((s) => s.kind === "todo") ?? sections[0];
      }
      if (!section) throw notFound("section_not_found", "Section not found");
      const number = (this.state.nextTaskNumber[project.id] = (this.state.nextTaskNumber[project.id] ?? 0) + 1);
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
        assigneeId: req.assigneeId && req.assigneeId.trim() ? req.assigneeId : null,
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
      if (task.assigneeId && !watchers.includes(task.assigneeId)) watchers.push(task.assigneeId);
      this.state.extras[taskId] = { checklist: [], links: [], attachmentIds: [], watchers };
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
    if (req.priority !== undefined && task.priority !== req.priority) return false;
    const status = req.status ?? "all";
    if (status === "open" && task.completedAt) return false;
    if (status === "completed" && !task.completedAt) return false;
    if (req.dueBefore && (!task.dueDate || task.dueDate > req.dueBefore)) return false;
    if (req.dueAfter && (!task.dueDate || task.dueDate < req.dueAfter)) return false;
    void userId;
    return true;
  }

  private sortTaskList(tasks: Task[], sort: ListTasksRequest["sort"] = "board"): Task[] {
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
        if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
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
        (t) => t.projectId === req.projectId && this.taskMatchesList(t, req, userId),
      ),
      req.sort ?? "board",
    );
    const page = all.slice(offset, offset + limit);
    const nextCursor = offset + page.length < all.length ? `o:${offset + page.length}` : undefined;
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
        if (req.workspaceId && project.workspaceId !== req.workspaceId) return false;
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
    const nextCursor = offset + page.length < all.length ? `o:${offset + page.length}` : undefined;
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
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
      }
      if (req.baseVersion !== task.version) {
        throw pmError("version_conflict", "Task changed on another device", {
          code: "failed_precondition",
          currentRevision: task.version,
        });
      }
      const nextAssignee =
        req.clearAssignee ? null : req.assigneeId === undefined ? task.assigneeId : req.assigneeId || null;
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
          nextAssignee !== task.assigneeId && nextAssignee !== null ? nextAssignee : undefined,
        labelIds: req.clearLabels ? undefined : req.labelIds,
      });
      if (req.title !== undefined) task.title = trimNfc(req.title);
      if (req.descriptionMarkdown !== undefined) task.descriptionMarkdown = req.descriptionMarkdown;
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
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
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
        if (plan.reason === "task_not_found") throw notFound("task_not_found", "Task not found");
        if (plan.reason === "section_not_found") throw notFound("section_not_found", "Section not found");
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
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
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
        throw pmError("project_permission_denied", "Watching is not available", {
          code: "permission_denied",
        });
      }
      const extra = (this.state.extras[ctx.task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      const has = extra.watchers.includes(userId);
      if (req.watching && !has) extra.watchers.push(userId);
      if (!req.watching && has) extra.watchers = extra.watchers.filter((id) => id !== userId);
      this.commit();
      return { taskId: ctx.task.id, watching: req.watching };
    });
  }

  /* ================= checklist ================= */

  private bumpTaskForDetail(task: Task, project: Project, userId: string): void {
    task.version += 1;
    const now = this.iso();
    task.updatedAt = now;
    project.version += 1;
    project.updatedAt = now;
    this.emit(project, "task_updated", { task: this.taskView(task, userId) });
  }

  addChecklistItem(req: AddChecklistItemRequest): ChecklistItem {
    const userId = this.caller();
    return this.idem("addChecklistItem", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.editTasks) {
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
      }
      const err = validateChecklistText(req.text);
      if (err) throw invalid("invalid_checklist_text", err, "text", 200);
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      if (extra.checklist.length >= CHECKLIST_PER_TASK_MAX) {
        throw pmError("checklist_limit_reached", "Checklist limit reached", {
          limit: CHECKLIST_PER_TASK_MAX,
        });
      }
      const lastRank = [...extra.checklist].sort(compareRank).at(-1)?.rank ?? null;
      const now = this.iso();
      const item: ChecklistItem = {
        id: this.id("chk"),
        taskId: task.id,
        text: trimNfc(req.text),
        done: false,
        rank: rankAfter(lastRank),
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      extra.checklist.push(item);
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return { ...clone(item), taskVersion: task.version };
    });
  }

  private checklistContext(itemId: string, userId: string) {
    for (const task of Object.values(this.state.tasks)) {
      const extra = this.state.extras[task.id];
      const item = extra?.checklist.find((c) => c.id === itemId);
      if (!item) continue;
      const access = this.projectAccess(task.projectId, userId);
      if (!access.perms.editTasks) {
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
      }
      return { task, item, extra, project: access.project };
    }
    throw notFound("checklist_not_found", "Checklist item not found");
  }

  updateChecklistItem(req: UpdateChecklistItemRequest): ChecklistItem {
    const userId = this.caller();
    return this.idem("updateChecklistItem", req.clientRequestId, () => {
      const { task, item, project } = this.checklistContext(req.itemId, userId);
      if (req.baseVersion !== item.version) {
        throw pmError("version_conflict", "Checklist item changed on another device", {
          code: "failed_precondition",
          currentRevision: item.version,
        });
      }
      if (req.text !== undefined) {
        const err = validateChecklistText(req.text);
        if (err) throw invalid("invalid_checklist_text", err, "text", 200);
        item.text = trimNfc(req.text);
      }
      if (req.done !== undefined) item.done = req.done;
      item.version += 1;
      item.updatedAt = this.iso();
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return { ...clone(item), taskVersion: task.version };
    });
  }

  deleteChecklistItem(req: DeleteChecklistItemRequest): TaskVersionedResponse {
    const userId = this.caller();
    return this.idem("deleteChecklistItem", req.clientRequestId, () => {
      const { task, item, extra, project } = this.checklistContext(req.itemId, userId);
      if (req.baseVersion !== item.version) {
        throw pmError("version_conflict", "Checklist item changed on another device", {
          code: "failed_precondition",
          currentRevision: item.version,
        });
      }
      extra.checklist = extra.checklist.filter((c) => c.id !== item.id);
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return { taskVersion: task.version };
    });
  }

  /* ================= comments ================= */

  listTaskComments(req: ListTaskCommentsRequest): ListTaskCommentsResponse {
    const userId = this.caller();
    const ctx = this.taskContext(req.taskId, userId);
    const limit = clampLimit(req.limit, 50, 200);
    const offset = parseCursorOffset(req.cursor);
    const all = sortComments(
      Object.values(this.state.comments).filter((c) => c.taskId === ctx.task.id),
    );
    const page = all.slice(offset, offset + limit);
    const nextCursor = offset + page.length < all.length ? `o:${offset + page.length}` : undefined;
    return {
      comments: page.map((c) => this.commentView(c)),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  private commentView(comment: TaskComment): TaskComment {
    const author = this.host.getUser(comment.authorId);
    return {
      ...clone(comment),
      ...(author ? { authorName: author.displayName, authorHandle: author.handle } : {}),
    };
  }

  createTaskComment(req: CreateTaskCommentRequest): TaskComment {
    const userId = this.caller();
    return this.idem("createTaskComment", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.comment) {
        throw pmError("project_permission_denied", "You do not have permission to comment", {
          code: "permission_denied",
        });
      }
      const err = validateCommentBody(req.bodyMarkdown);
      if (err) throw invalid("invalid_comment_body", err, "bodyMarkdown", COMMENT_BODY_MAX_BYTES);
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
      this.emit(project, "comment_created", { comment: this.commentView(comment) });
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
      const { comment, task, project, perms } = this.commentContext(req.commentId, userId);
      if (comment.deletedAt) throw pmError("comment_deleted", "Comment was deleted");
      if (comment.authorId !== userId) {
        throw pmError("not_comment_author", "Only the author can edit this comment", {
          code: "permission_denied",
        });
      }
      if (!perms.comment) {
        throw pmError("project_permission_denied", "You do not have permission to comment", {
          code: "permission_denied",
        });
      }
      if (req.baseVersion !== comment.version) {
        throw pmError("version_conflict", "Comment changed on another device", {
          code: "failed_precondition",
          currentRevision: comment.version,
        });
      }
      const err = validateCommentBody(req.bodyMarkdown);
      if (err) throw invalid("invalid_comment_body", err, "bodyMarkdown", COMMENT_BODY_MAX_BYTES);
      comment.bodyMarkdown = req.bodyMarkdown;
      comment.editedAt = this.iso();
      comment.updatedAt = comment.editedAt;
      comment.version += 1;
      project.version += 1;
      project.updatedAt = comment.updatedAt;
      this.emit(project, "comment_updated", { comment: this.commentView(comment) });
      void task;
      this.commit();
      return this.commentView(comment);
    });
  }

  deleteTaskComment(req: DeleteTaskCommentRequest): TaskComment {
    const userId = this.caller();
    return this.idem("deleteTaskComment", req.clientRequestId, () => {
      const { comment, project, perms } = this.commentContext(req.commentId, userId);
      const isAuthor = comment.authorId === userId;
      if (!isAuthor && !perms.moderateComments) {
        throw pmError("project_permission_denied", "You do not have permission to delete this comment", {
          code: "permission_denied",
        });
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
      this.emit(project, "comment_deleted", { comment: this.commentView(comment) });
      this.commit();
      return this.commentView(comment);
    });
  }

  /* ================= attachments & links ================= */

  bindTaskAttachment(req: BindTaskAttachmentRequest): TaskAttachment {
    const userId = this.caller();
    return this.idem("bindTaskAttachment", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.editTasks) {
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
      }
      const info = this.host.getAttachment(req.attachmentId);
      if (!info) throw notFound("attachment_not_found", "Attachment not found");
      if (info.ownerId !== userId) throw notFound("attachment_not_found", "Attachment not found");
      if (info.status !== "ready") {
        throw pmError("attachment_not_ready", "Attachment is not ready", { field: "attachmentId" });
      }
      const boundTask = this.state.attachmentBindings[req.attachmentId];
      if (boundTask && boundTask !== task.id) {
        throw pmError("attachment_already_bound", "Attachment is bound to another task");
      }
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      if (!extra.attachmentIds.includes(req.attachmentId)) {
        if (extra.attachmentIds.length >= TASK_ATTACHMENTS_MAX) {
          throw pmError("attachment_limit_reached", "Attachment limit reached", {
            limit: TASK_ATTACHMENTS_MAX,
          });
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

  unbindTaskAttachment(req: UnbindTaskAttachmentRequest): TaskVersionedResponse {
    const userId = this.caller();
    return this.idem("unbindTaskAttachment", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.editTasks) {
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
      }
      const extra = this.state.extras[task.id];
      if (!extra || !extra.attachmentIds.includes(req.attachmentId)) {
        throw notFound("attachment_not_found", "Attachment not found");
      }
      extra.attachmentIds = extra.attachmentIds.filter((id) => id !== req.attachmentId);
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
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
      }
      const validKinds = ["message", "room", "document_room", "forum_post", "external_url"];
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
        if (req.url) throw invalid("invalid_link_url", "URL is only allowed for external links", "url");
        refId = req.refId.trim();
      }
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      if (extra.links.length >= TASK_LINKS_MAX) {
        throw pmError("link_limit_reached", "Link limit reached", { limit: TASK_LINKS_MAX });
      }
      if (req.kind !== "external_url" && extra.links.some((l) => l.kind === req.kind && l.refId === refId)) {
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
      return { ...this.resolveLinks([link], userId)[0], taskVersion: task.version };
    });
  }

  removeTaskLink(req: RemoveTaskLinkRequest): TaskVersionedResponse {
    const userId = this.caller();
    return this.idem("removeTaskLink", req.clientRequestId, () => {
      let found: { task: Task; project: Project } | null = null;
      for (const task of Object.values(this.state.tasks)) {
        const extra = this.state.extras[task.id];
        if (!extra?.links.some((l) => l.id === req.linkId)) continue;
        found = { task, project: this.projectAccess(task.projectId, userId).project };
        break;
      }
      if (!found) throw notFound("link_not_found", "Link not found");
      const perms = this.projectAccess(found.project.id, userId).perms;
      if (!perms.editTasks) {
        throw pmError("project_permission_denied", "You do not have permission to do that", {
          code: "permission_denied",
        });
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
        source.text.trim().split(/\r?\n/)[0]?.trim() || source.filename || "Task from message";
      const title = Array.from(rawTitle).slice(0, 120).join("");
      const sectionId =
        req.sectionId && req.sectionId.trim() !== ""
          ? req.sectionId
          : this.sortedSections(project.id).find((s) => s.kind === "todo")?.id ?? "";
      const task = this.createTask({
        clientRequestId: `${requireRequestId(req.clientRequestId)}_t`.slice(0, 64),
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
    if (ids.length === 0) throw invalid("invalid_task_ids", "At least one task id is required", "taskIds");
    if (ids.length > TASK_REFS_MAX) {
      throw invalid("invalid_task_ids", `At most ${TASK_REFS_MAX} task refs`, "taskIds", TASK_REFS_MAX);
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

  syncProject(req: SyncProjectRequest): SyncProjectResponse {
    const userId = this.caller();
    const access = this.projectAccess(req.projectId, userId);
    const project = access.project;
    const limit = clampLimit(req.limit, 200, 200);
    const log = this.state.events[project.id] ?? [];
    const earliest = log[0]?.seq;
    // Retention window compaction: if caller's cursor predates retained
    // events and history is incomplete, return a full snapshot.
    const compacted =
      project.activitySeq > 0 &&
      req.afterSeq >= 0 &&
      log.length > 0 &&
      req.afterSeq + 1 < (earliest ?? 1);
    if (compacted) {
      return {
        events: [],
        nextSeq: project.activitySeq,
        hasMore: false,
        fullSnapshot: true,
        snapshot: {
          project: this.projectView(project, userId),
          sections: this.sortedSections(project.id).map((s) => this.sectionView(s)),
          labels: Object.values(this.state.labels)
            .filter((l) => l.projectId === project.id)
            .map((l) => clone(l)),
        },
      };
    }
    const pending = log.filter((e) => e.seq > req.afterSeq).sort((a, b) => a.seq - b.seq);
    const page = pending.slice(0, limit);
    const hasMore = page.length < pending.length;
    const nextSeq = page.length > 0 ? page[page.length - 1].seq : req.afterSeq;
    return {
      events: clone(page),
      nextSeq,
      hasMore,
      fullSnapshot: false,
    };
  }

  searchTasks(req: SearchTasksRequest): SearchTasksResponse {
    const userId = this.caller();
    const limit = clampLimit(req.limit, 25, 50);
    const offset = parseCursorOffset(req.cursor);
    const query = req.query.trim().toLowerCase();
    if (!query) return { tasks: [], ...(offset > 0 ? {} : {}) } as SearchTasksResponse;
    const hits: TaskSearchHit[] = [];
    for (const task of Object.values(this.state.tasks)) {
      if (task.deletedAt) continue;
      const project = this.state.projects[task.projectId];
      if (!project || project.deletedAt) continue;
      if (req.projectId && task.projectId !== req.projectId) continue;
      if (project.status === "archived" && !req.projectId) continue;
      if (req.workspaceId && project.workspaceId !== req.workspaceId) continue;
      try {
        this.projectAccess(task.projectId, userId);
      } catch {
        continue;
      }
      const haystack = `${task.title}\n${task.descriptionMarkdown}`.toLowerCase();
      if (!haystack.includes(query)) continue;
      const index = haystack.indexOf(query);
      const start = Math.max(0, index - 40);
      const snippet = `${start > 0 ? "…" : ""}${haystack.slice(start, index + query.length + 80).trim()}${index + query.length + 80 < haystack.length ? "…" : ""}`;
      const view = this.taskView(task, userId);
      hits.push({
        ...view,
        projectKey: project.key,
        projectName: project.name,
        score: 1,
        snippet,
      });
    }
    hits.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    const page = hits.slice(offset, offset + limit);
    const nextCursor = offset + page.length < hits.length ? `o:${offset + page.length}` : undefined;
    return {
      tasks: page,
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  /* ================= notifications ================= */

  listNotifications(req: ListNotificationsRequest): ListNotificationsResponse {
    const userId = this.caller();
    const limit = clampLimit(req.limit, 25, 50);
    const offset = parseCursorOffset(req.cursor);
    const all = Object.values(this.state.notifications)
      .filter((n) => n.userId === userId)
      .filter((n) => (req.workspaceId ? n.workspaceId === req.workspaceId : true))
      .filter((n) => (req.unreadOnly ? !n.readAt : true))
      .map((n) => this.notificationView(n))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    const page = all.slice(offset, offset + limit);
    const nextCursor = offset + page.length < all.length ? `o:${offset + page.length}` : undefined;
    return {
      notifications: page,
      unreadCount: this.unreadCountFor(userId),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  private notificationView(n: Notification): Notification {
    const actor = this.host.getUser(n.actorId);
    const project = this.state.projects[n.projectId];
    const task = n.taskId ? this.state.tasks[n.taskId] : undefined;
    return {
      ...clone(n),
      ...(actor ? { actorName: actor.displayName, actorHandle: actor.handle } : {}),
      ...(project ? { projectKey: project.key, projectName: project.name } : {}),
      ...(task ? { taskTitle: task.title, taskNumber: task.number } : {}),
    };
  }

  markNotificationsRead(req: MarkNotificationsReadRequest): NotificationsSummary {
    const userId = this.caller();
    if (req.ids && req.ids.length > 100) {
      throw invalid("invalid_notification_ids", "At most 100 ids", "ids", 100);
    }
    const now = this.iso();
    let changed = 0;
    for (const n of Object.values(this.state.notifications)) {
      if (n.userId !== userId || n.readAt) continue;
      const matchIds = req.ids && req.ids.length > 0 ? req.ids.includes(n.id) : false;
      const matchAll = req.all === true;
      const matchThrough =
        req.throughCreatedAt !== undefined && n.createdAt <= req.throughCreatedAt;
      if (matchIds || matchAll || matchThrough) {
        n.readAt = now;
        n.version += 1;
        changed += 1;
      }
    }
    if (changed > 0) {
      this.host.publishUser(userId, {
        type: "notification_summary",
        notificationSummary: { unreadCount: this.unreadCountFor(userId) },
      });
      this.commit();
    }
    return { unreadCount: this.unreadCountFor(userId) };
  }
}

function parseCursorOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  const match = /^o:(\d+)$/.exec(cursor);
  if (!match) return 0;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

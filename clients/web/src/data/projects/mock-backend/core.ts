/* Mock Projects backend core: shared state/host access, permissions, views, validation, idempotency, events, notifications. */
import type {
  CreateTaskRequest,
  Notification,
  Project,
  ProjectEvent,
  ProjectMember,
  ProjectRole,
  ProjectSection,
  Task,
  TaskAttachment,
  TaskDetail,
  TaskLink,
  TaskSummary,
} from "../../../core/projects/types.ts";
import { permissionsFor } from "../../../core/projects/permissions.ts";
import { compareRank } from "../../../core/projects/rank.ts";
import { validateTaskLabelCount } from "../../../core/projects/validation.ts";
import { formatTaskKey } from "../../../core/projects/version.ts";
import {
  clone,
  invalid,
  notFound,
  nowIso,
  pmError,
  requireRequestId,
} from "./helpers.ts";
import type { MockProjectsHost, MockProjectsState } from "./state.ts";

export type ProjectAccess = {
  project: Project;
  perms: ReturnType<typeof permissionsFor>;
  role: ProjectRole | null;
  isAdmin: boolean;
};

export abstract class MockProjectsCore {
  protected readonly host: MockProjectsHost;
  protected readonly state: MockProjectsState;
  abstract createTask(req: CreateTaskRequest): Task;

  constructor(host: MockProjectsHost, state: MockProjectsState) {
    this.host = host;
    this.state = state;
  }

  protected now(): number {
    return this.host.nowMs();
  }

  protected iso(): string {
    return nowIso(this.now());
  }

  protected id(prefix: string): string {
    return this.host.nextId(prefix);
  }

  protected commit(): void {
    this.host.persist();
  }

  protected caller(): string {
    return this.host.currentUserId();
  }

  /* ---- access control ---- */

  protected projectAccess(projectId: string, userId: string) {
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

  protected requirePerm(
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
      throw pmError(
        "project_permission_denied",
        "You do not have permission to do that",
        {
          code: "permission_denied",
        },
      );
    }
    return access;
  }

  protected taskContext(taskId: string, userId: string) {
    const task = this.state.tasks[taskId];
    if (!task) throw notFound("task_not_found", "Task not found");
    const access = this.projectAccess(task.projectId, userId);
    if (task.deletedAt) throw notFound("task_not_found", "Task not found");
    return { task, ...access };
  }

  protected memberFor(projectId: string, userId: string): ProjectMember {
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

  protected idem<T>(
    method: string,
    requestId: string | undefined,
    fn: () => T,
  ): T {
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

  protected emit(
    project: Project,
    type: ProjectEvent["type"],
    payload: Partial<ProjectEvent>,
  ): ProjectEvent {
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

  protected notify(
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

  protected pendingNotificationIso(): string {
    return this.iso();
  }

  protected unreadCountFor(userId: string): number {
    return Object.values(this.state.notifications).filter(
      (n) => n.userId === userId && !n.readAt,
    ).length;
  }

  /* ---- mappers ---- */

  protected projectView(project: Project, userId: string): Project {
    const members = this.state.members[project.id] ?? [];
    const explicit = members.find((m) => m.userId === userId)?.role ?? null;
    const isAdmin = this.host.isWorkspaceAdmin(project.workspaceId, userId);
    const perms = permissionsFor({
      visibility: project.visibility,
      role: explicit,
      isWorkspaceMember: this.host.isWorkspaceMember(
        project.workspaceId,
        userId,
      ),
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

  protected taskView(task: Task, userId: string): TaskSummary {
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

  protected sectionView(section: ProjectSection): ProjectSection {
    return clone(section);
  }

  protected memberView(member: ProjectMember): ProjectMember {
    const user = this.host.getUser(member.userId);
    return {
      ...clone(member),
      displayName: member.displayName ?? user?.displayName ?? member.userId,
      handle: member.handle ?? user?.handle ?? member.userId,
      ...(user?.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    };
  }

  protected visibleProjects(userId: string): Project[] {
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

  protected validateAssignee(project: Project, assigneeId: string): void {
    if (!this.host.isWorkspaceMember(project.workspaceId, assigneeId)) {
      throw invalid(
        "invalid_assignee",
        "Assignee is not a workspace member",
        "assigneeId",
      );
    }
    if (project.visibility === "private") {
      const isMember = (this.state.members[project.id] ?? []).some(
        (m) => m.userId === assigneeId,
      );
      const isAdmin = this.host.isWorkspaceAdmin(
        project.workspaceId,
        assigneeId,
      );
      if (!isMember && !isAdmin) {
        throw invalid(
          "invalid_assignee",
          "Assignee cannot view this project",
          "assigneeId",
        );
      }
    }
  }

  protected validateLabels(
    projectId: string,
    labelIds: readonly string[],
  ): void {
    const countError = validateTaskLabelCount(labelIds);
    if (countError) throw invalid("too_many_labels", countError, "labelIds", 5);
    const valid = new Set(
      Object.values(this.state.labels)
        .filter((l) => l.projectId === projectId)
        .map((l) => l.id),
    );
    for (const id of labelIds) {
      if (!valid.has(id))
        throw invalid("invalid_labels", "Unknown label", "labelIds");
    }
  }

  protected validateTaskSection(
    projectId: string,
    sectionId: string,
  ): ProjectSection {
    const section = this.state.sections[sectionId];
    if (!section || section.projectId !== projectId) {
      throw notFound("section_not_found", "Section not found");
    }
    return section;
  }

  protected sortedSections(projectId: string): ProjectSection[] {
    return Object.values(this.state.sections)
      .filter((s) => s.projectId === projectId)
      .sort(compareRank);
  }

  protected sortedTasksInSection(sectionId: string): Task[] {
    return Object.values(this.state.tasks)
      .filter((t) => t.sectionId === sectionId && !t.deletedAt)
      .sort(compareRank);
  }

  protected taskDetailView(
    task: Task,
    userId: string,
    access: ProjectAccess,
  ): TaskDetail {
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

  protected resolveLinks(
    links: readonly TaskLink[],
    userId: string,
  ): TaskLink[] {
    return links.map((link) => {
      const resolved = this.host.resolveLinkTarget(
        link.kind,
        link.refId ?? link.url ?? "",
        userId,
      );
      return {
        ...clone(link),
        accessible: resolved.accessible,
        ...(resolved.accessible && resolved.title
          ? { title: resolved.title }
          : {}),
        ...(resolved.accessible && resolved.snippet
          ? { snippet: resolved.snippet }
          : {}),
      };
    });
  }

  protected bumpTaskForDetail(
    task: Task,
    project: Project,
    userId: string,
  ): void {
    task.version += 1;
    const now = this.iso();
    task.updatedAt = now;
    project.version += 1;
    project.updatedAt = now;
    this.emit(project, "task_updated", { task: this.taskView(task, userId) });
  }
}

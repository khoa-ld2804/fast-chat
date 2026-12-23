import { timestampFromDate, type Timestamp } from "@bufbuild/protobuf/wkt";
import {
  ProjectVisibility,
  type ChecklistItem as ProtoChecklistItem,
  type Label as ProtoLabel,
  type Notification as ProtoNotification,
  type Project as ProtoProject,
  type ProjectEvent as ProtoProjectEvent,
  type ProjectMember as ProtoProjectMember,
  type ProjectSection as ProtoProjectSection,
  type ProjectSnapshot as ProtoProjectSnapshot,
  type ProjectView as ProtoProjectView,
  type Task as ProtoTask,
  type TaskAttachment as ProtoTaskAttachment,
  type TaskComment as ProtoTaskComment,
  type TaskDetail as ProtoTaskDetail,
  type TaskLink as ProtoTaskLink,
  type TaskSearchHit as ProtoTaskSearchHit,
} from "../../../gen/chat/v1/chat_pb";
import { ChatApiError } from "../../../core/api/errors";
import { permissionsFromBits } from "../../../core/projects/permissions";
import type {
  ChecklistItem,
  Label,
  Notification,
  Project,
  ProjectEvent,
  ProjectMember,
  ProjectSection,
  ProjectView,
  Task,
  TaskAttachment,
  TaskComment,
  TaskDetail,
  TaskLink,
  TaskSearchHit,
} from "../../../core/api/types";
import { mapAttachment } from "./chat-mappers";
import {
  labelToneFromProto,
  notificationKindFromProto,
  projectEventTypeFromProto,
  projectRoleFromProto,
  projectStatusFromProto,
  sectionKindFromProto,
  taskLinkKindFromProto,
  taskPriorityFromProto,
} from "./project-enums";
import { iso, isoOr, parseBigInt } from "./proto";

export function mapProject(p: ProtoProject): Project {
  const visibility =
    p.visibility === ProjectVisibility.WORKSPACE
      ? "workspace"
      : p.visibility === ProjectVisibility.PRIVATE
        ? "private"
        : "workspace";
  return {
    id: p.id,
    workspaceId: p.workspaceId,
    key: p.key,
    name: p.name,
    descriptionMarkdown: p.descriptionMarkdown,
    visibility,
    leadId: p.leadId,
    status:
      projectStatusFromProto(p.status) === "archived" ? "archived" : "active",
    version: parseBigInt(p.version),
    activitySeq: parseBigInt(p.activitySeq),
    createdBy: p.createdBy,
    createdAt: isoOr(p.createdAt),
    updatedAt: isoOr(p.updatedAt),
    ...(p.archivedAt ? { archivedAt: iso(p.archivedAt) } : {}),
    ...(p.deletedAt ? { deletedAt: iso(p.deletedAt) } : {}),
    callerPermissions: permissionsFromBits(p.callerPermissions, {
      join:
        visibility === "workspace" &&
        p.callerPermissions !== 0 &&
        (p.callerPermissions & 2) === 0,
    }),
    openTaskCount: p.openTaskCount,
    memberCount: p.memberCount,
  };
}

export function mapProjectMember(m: ProtoProjectMember): ProjectMember {
  return {
    projectId: m.projectId,
    userId: m.userId,
    role: projectRoleFromProto(m.role) as ProjectMember["role"],
    joinedAt: isoOr(m.joinedAt),
    ...(m.displayName ? { displayName: m.displayName } : {}),
    ...(m.handle ? { handle: m.handle } : {}),
    ...(m.avatarUrl ? { avatarUrl: m.avatarUrl } : {}),
  };
}

export function mapProjectSection(s: ProtoProjectSection): ProjectSection {
  return {
    id: s.id,
    projectId: s.projectId,
    name: s.name,
    kind: sectionKindFromProto(s.kind) as ProjectSection["kind"],
    rank: s.rank,
    version: parseBigInt(s.version),
    createdAt: isoOr(s.createdAt),
    updatedAt: isoOr(s.updatedAt),
  };
}

export function mapLabel(l: ProtoLabel): Label {
  return {
    id: l.id,
    projectId: l.projectId,
    name: l.name,
    tone: labelToneFromProto(l.tone),
    version: parseBigInt(l.version),
    createdAt: isoOr(l.createdAt),
    updatedAt: isoOr(l.updatedAt),
  };
}

export function mapTask(t: ProtoTask): Task {
  return {
    id: t.id,
    projectId: t.projectId,
    projectKey: t.projectKey || undefined,
    sectionId: t.sectionId,
    number: parseBigInt(t.number),
    taskRef: t.taskRef || undefined,
    title: t.title,
    descriptionMarkdown: t.descriptionMarkdown,
    assigneeId: t.assigneeId || null,
    priority: taskPriorityFromProto(t.priority),
    dueDate: t.dueDate || null,
    labelIds: [...t.labelIds],
    createdBy: t.createdBy,
    completedAt: t.completedAt ? (iso(t.completedAt) ?? null) : null,
    rank: t.rank,
    version: parseBigInt(t.version),
    createdAt: isoOr(t.createdAt),
    updatedAt: isoOr(t.updatedAt),
    deletedAt: t.deletedAt ? (iso(t.deletedAt) ?? null) : null,
    watching: t.watching,
  };
}

export function mapChecklistItem(c: ProtoChecklistItem): ChecklistItem {
  const taskVersion = parseBigInt(c.taskVersion);
  return {
    id: c.id,
    taskId: c.taskId,
    text: c.text,
    done: c.done,
    rank: c.rank,
    version: parseBigInt(c.version),
    ...(taskVersion > 0 ? { taskVersion } : {}),
    createdAt: isoOr(c.createdAt),
    updatedAt: isoOr(c.updatedAt),
  };
}

export function mapTaskComment(c: ProtoTaskComment): TaskComment {
  return {
    id: c.id,
    taskId: c.taskId,
    authorId: c.authorId,
    authorName: c.authorDisplayName || undefined,
    authorHandle: c.authorHandle || undefined,
    bodyMarkdown: c.bodyMarkdown,
    clientCommentId: c.clientCommentId || undefined,
    version: parseBigInt(c.version),
    createdAt: isoOr(c.createdAt),
    updatedAt: iso(c.editedAt) ?? isoOr(c.createdAt),
    editedAt: iso(c.editedAt),
    deletedAt: iso(c.deletedAt),
    anonymous: !c.authorId,
  };
}

export function mapTaskAttachment(a: ProtoTaskAttachment): TaskAttachment {
  const att = a.attachment ? mapAttachment(a.attachment) : undefined;
  const attachmentId = att?.id ?? "";
  const taskVersion = parseBigInt(a.taskVersion);
  return {
    id: `${attachmentId}:${a.taskId}`,
    taskId: a.taskId,
    attachmentId,
    filename: att?.filename ?? "",
    mimeType: att?.contentType,
    sizeBytes: att?.size,
    url: att?.downloadUrl,
    addedBy: a.addedBy,
    createdAt: isoOr(a.createdAt),
    createdBy: a.addedBy,
    ...(taskVersion > 0 ? { taskVersion } : {}),
  };
}

export function mapTaskLink(l: ProtoTaskLink): TaskLink {
  const taskVersion = parseBigInt(l.taskVersion);
  return {
    id: l.id,
    taskId: l.taskId,
    kind: taskLinkKindFromProto(l.kind) as Exclude<
      TaskLink["kind"],
      "unspecified"
    >,
    ...(l.refId ? { refId: l.refId } : {}),
    ...(l.url ? { url: l.url } : {}),
    accessible: l.accessible,
    ...(l.accessible && l.title ? { title: l.title } : {}),
    ...(l.accessible && l.snippet ? { snippet: l.snippet } : {}),
    createdBy: l.createdBy,
    createdAt: isoOr(l.createdAt),
    ...(taskVersion > 0 ? { taskVersion } : {}),
  };
}

export function mapProjectView(v: ProtoProjectView): ProjectView {
  const project = v.project ? mapProject(v.project) : undefined;
  if (!project) throw new ChatApiError("not_found", "Project not found");
  const callerPermissions = permissionsFromBits(v.callerPermissions, {
    join:
      project.visibility === "workspace" &&
      v.callerPermissions !== 0 &&
      (v.callerPermissions & 2) === 0 &&
      !v.members.some((m) => m.userId === project.leadId && false),
  });
  return {
    project: { ...project, callerPermissions },
    callerPermissions,
    sections: v.sections.map(mapProjectSection),
    labels: v.labels.map(mapLabel),
    members: v.members.map(mapProjectMember),
    activitySeq: parseBigInt(v.activitySeq),
    unreadNotificationCount: v.unreadNotificationCount,
  };
}

export function mapTaskDetail(d: ProtoTaskDetail): TaskDetail {
  if (!d.task) throw new ChatApiError("not_found", "Task not found");
  const task = mapTask(d.task);
  const labels = d.labels.map(mapLabel);
  return {
    ...task,
    labels,
    checklist: d.checklist.map(mapChecklistItem),
    links: d.links.map(mapTaskLink),
    attachments: d.attachments.map(mapTaskAttachment),
    watching: d.watching,
    callerPermissions: permissionsFromBits(d.callerPermissions, {
      archived: false,
    }),
    commentCount: d.commentCount,
    watcherCount: 0,
  };
}

export function mapProjectEvent(e: ProtoProjectEvent): ProjectEvent {
  const base: ProjectEvent = {
    version: e.version,
    projectId: e.projectId,
    seq: parseBigInt(e.seq),
    type: projectEventTypeFromProto(e.type),
    sentAtMs: parseBigInt(e.sentAtMs),
  };
  switch (e.payload.case) {
    case "project":
      return { ...base, project: mapProject(e.payload.value) };
    case "section":
      return { ...base, section: mapProjectSection(e.payload.value) };
    case "label":
      return { ...base, label: mapLabel(e.payload.value) };
    case "task":
      return { ...base, task: mapTask(e.payload.value) };
    case "comment":
      return { ...base, comment: mapTaskComment(e.payload.value) };
    case "taskDeleted": {
      const p = e.payload.value;
      return {
        ...base,
        taskDeleted: {
          taskId: p.taskId,
          projectId: p.projectId,
          version: parseBigInt(p.version),
          deletedAtMs: parseBigInt(p.deletedAtMs),
          deletedAt: new Date(parseBigInt(p.deletedAtMs)).toISOString(),
        },
      };
    }
    case "sectionDeleted": {
      const p = e.payload.value;
      return {
        ...base,
        sectionDeleted: {
          id: p.id,
          projectId: p.projectId,
          version: parseBigInt(p.version),
          ...(p.targetSectionId ? { targetSectionId: p.targetSectionId } : {}),
        },
      };
    }
    case "labelDeleted": {
      const p = e.payload.value;
      return {
        ...base,
        labelDeleted: {
          id: p.id,
          projectId: p.projectId,
          version: parseBigInt(p.version),
        },
      };
    }
    default:
      return base;
  }
}

export function mapNotification(n: ProtoNotification): Notification {
  return {
    id: n.id,
    userId: n.userId,
    workspaceId: n.workspaceId,
    kind: notificationKindFromProto(n.kind),
    projectId: n.projectId,
    ...(n.taskId ? { taskId: n.taskId } : {}),
    ...(n.commentId ? { commentId: n.commentId } : {}),
    actorId: n.actorId,
    createdAt: isoOr(n.createdAt),
    ...(n.readAt ? { readAt: iso(n.readAt) } : {}),
    version: parseBigInt(n.version),
  };
}

export function mapTaskSearchHit(hit: ProtoTaskSearchHit): TaskSearchHit {
  const task = hit.task ? mapTask(hit.task) : undefined;
  if (!task) {
    return {
      id: "",
      projectId: "",
      projectKey: hit.projectKey,
      sectionId: "",
      number: 0,
      title: "",
      descriptionMarkdown: "",
      assigneeId: null,
      priority: "none",
      dueDate: null,
      labelIds: [],
      createdBy: "",
      completedAt: null,
      rank: "",
      version: 0,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectName: hit.projectName,
      score: hit.score,
      snippet: hit.snippet,
    };
  }
  return {
    ...task,
    projectKey: hit.projectKey || task.projectKey || "",
    projectName: hit.projectName || undefined,
    score: hit.score,
    snippet: hit.snippet || undefined,
  };
}

export function mapProjectSnapshot(s: ProtoProjectSnapshot) {
  return {
    project: s.project ? mapProject(s.project) : undefined,
    sections: s.sections.map(mapProjectSection),
    labels: s.labels.map(mapLabel),
  };
}

export function optionalTimestamp(
  value: string | undefined,
): Timestamp | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : timestampFromDate(date);
}

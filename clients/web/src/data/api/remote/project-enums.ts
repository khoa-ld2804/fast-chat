import {
  LabelTone,
  NotificationKind,
  ProjectEventType,
  ProjectMemberRole,
  ProjectStatus,
  ProjectVisibility,
  SectionKind,
  TaskLinkKind,
  TaskPriority,
  TaskSort,
  TaskStatusFilter,
} from "../../../gen/chat/v1/chat_pb";
import type {
  Label,
  Notification,
  ProjectEvent,
  Task,
  TaskLink,
} from "../../../core/api/types";

/* ======================= project management (PM v1) ======================= */

export function projectVisibilityToProto(
  v: string | undefined,
): ProjectVisibility {
  if (v === "workspace") return ProjectVisibility.WORKSPACE;
  if (v === "private") return ProjectVisibility.PRIVATE;
  return ProjectVisibility.UNSPECIFIED;
}

export function projectStatusFromProto(
  v: ProjectStatus,
): "unspecified" | "active" | "archived" {
  if (v === ProjectStatus.ACTIVE) return "active";
  if (v === ProjectStatus.ARCHIVED) return "archived";
  return "unspecified";
}

export function projectRoleFromProto(
  v: ProjectMemberRole,
): "unspecified" | "viewer" | "editor" | "lead" {
  if (v === ProjectMemberRole.VIEWER) return "viewer";
  if (v === ProjectMemberRole.EDITOR) return "editor";
  if (v === ProjectMemberRole.LEAD) return "lead";
  return "unspecified";
}

export function projectRoleToProto(v: string): ProjectMemberRole {
  if (v === "viewer") return ProjectMemberRole.VIEWER;
  if (v === "editor") return ProjectMemberRole.EDITOR;
  if (v === "lead") return ProjectMemberRole.LEAD;
  return ProjectMemberRole.UNSPECIFIED;
}

export function sectionKindFromProto(
  v: SectionKind,
): "unspecified" | "todo" | "in_progress" | "done" {
  if (v === SectionKind.TODO) return "todo";
  if (v === SectionKind.IN_PROGRESS) return "in_progress";
  if (v === SectionKind.DONE) return "done";
  return "unspecified";
}

export function sectionKindToProto(v: string): SectionKind {
  if (v === "todo") return SectionKind.TODO;
  if (v === "in_progress") return SectionKind.IN_PROGRESS;
  if (v === "done") return SectionKind.DONE;
  return SectionKind.UNSPECIFIED;
}

export function taskPriorityFromProto(v: TaskPriority): Task["priority"] {
  switch (v) {
    case TaskPriority.LOW:
      return "low";
    case TaskPriority.MEDIUM:
      return "medium";
    case TaskPriority.HIGH:
      return "high";
    case TaskPriority.URGENT:
      return "urgent";
    default:
      return "none";
  }
}

export function taskPriorityToProto(v: string | undefined): TaskPriority {
  switch (v) {
    case "low":
      return TaskPriority.LOW;
    case "medium":
      return TaskPriority.MEDIUM;
    case "high":
      return TaskPriority.HIGH;
    case "urgent":
      return TaskPriority.URGENT;
    default:
      return TaskPriority.NONE;
  }
}

export function labelToneFromProto(v: LabelTone): Label["tone"] {
  switch (v) {
    case LabelTone.ACCENT:
      return "accent";
    case LabelTone.SUCCESS:
      return "success";
    case LabelTone.WARNING:
      return "warning";
    case LabelTone.DANGER:
      return "danger";
    default:
      return "neutral";
  }
}

export function labelToneToProto(v: string): LabelTone {
  switch (v) {
    case "accent":
      return LabelTone.ACCENT;
    case "success":
      return LabelTone.SUCCESS;
    case "warning":
      return LabelTone.WARNING;
    case "danger":
      return LabelTone.DANGER;
    case "neutral":
      return LabelTone.NEUTRAL;
    default:
      return LabelTone.UNSPECIFIED;
  }
}

export function taskLinkKindFromProto(
  v: TaskLinkKind,
): TaskLink["kind"] | "unspecified" {
  switch (v) {
    case TaskLinkKind.MESSAGE:
      return "message";
    case TaskLinkKind.ROOM:
      return "room";
    case TaskLinkKind.DOCUMENT_ROOM:
      return "document_room";
    case TaskLinkKind.FORUM_POST:
      return "forum_post";
    case TaskLinkKind.EXTERNAL_URL:
      return "external_url";
    default:
      return "unspecified";
  }
}

export function taskLinkKindToProto(v: string): TaskLinkKind {
  switch (v) {
    case "message":
      return TaskLinkKind.MESSAGE;
    case "room":
      return TaskLinkKind.ROOM;
    case "document_room":
      return TaskLinkKind.DOCUMENT_ROOM;
    case "forum_post":
      return TaskLinkKind.FORUM_POST;
    case "external_url":
      return TaskLinkKind.EXTERNAL_URL;
    default:
      return TaskLinkKind.UNSPECIFIED;
  }
}

export function notificationKindFromProto(
  v: NotificationKind,
): Notification["kind"] {
  switch (v) {
    case NotificationKind.ASSIGNED:
      return "assigned";
    case NotificationKind.MENTIONED:
      return "mentioned";
    case NotificationKind.COMMENTED:
      return "commented";
    case NotificationKind.COMPLETED:
      return "completed";
    case NotificationKind.PROJECT_ACCESS:
      return "project_access";
    default:
      return "unspecified";
  }
}

export function projectEventTypeFromProto(
  v: ProjectEventType,
): ProjectEvent["type"] {
  switch (v) {
    case ProjectEventType.PROJECT_UPDATED:
      return "project_updated";
    case ProjectEventType.PROJECT_DELETED:
      return "project_deleted";
    case ProjectEventType.SECTION_CREATED:
      return "section_created";
    case ProjectEventType.SECTION_UPDATED:
      return "section_updated";
    case ProjectEventType.SECTION_DELETED:
      return "section_deleted";
    case ProjectEventType.LABEL_CREATED:
      return "label_created";
    case ProjectEventType.LABEL_UPDATED:
      return "label_updated";
    case ProjectEventType.LABEL_DELETED:
      return "label_deleted";
    case ProjectEventType.TASK_CREATED:
      return "task_created";
    case ProjectEventType.TASK_UPDATED:
      return "task_updated";
    case ProjectEventType.TASK_MOVED:
      return "task_moved";
    case ProjectEventType.TASK_DELETED:
      return "task_deleted";
    case ProjectEventType.COMMENT_CREATED:
      return "comment_created";
    case ProjectEventType.COMMENT_UPDATED:
      return "comment_updated";
    case ProjectEventType.COMMENT_DELETED:
      return "comment_deleted";
    default:
      return "unspecified";
  }
}

export function taskStatusFilterToProto(
  v: string | undefined,
): TaskStatusFilter {
  if (v === "open") return TaskStatusFilter.OPEN;
  if (v === "completed") return TaskStatusFilter.COMPLETED;
  if (v === "all") return TaskStatusFilter.ALL;
  return TaskStatusFilter.UNSPECIFIED;
}

export function taskSortToProto(v: string | undefined): TaskSort {
  if (v === "board") return TaskSort.BOARD;
  if (v === "due") return TaskSort.DUE;
  if (v === "priority") return TaskSort.PRIORITY;
  if (v === "updated") return TaskSort.UPDATED;
  return TaskSort.UNSPECIFIED;
}

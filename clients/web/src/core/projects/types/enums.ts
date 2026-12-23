/* Project Management enums as lowercase string unions and ordered option lists. */

export type ProjectVisibility = "unspecified" | "workspace" | "private";
export type ProjectStatus = "unspecified" | "active" | "archived";
export type ProjectRole = "unspecified" | "viewer" | "editor" | "lead";
export type SectionKind = "unspecified" | "todo" | "in_progress" | "done";
export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";
export type TaskStatusFilter = "open" | "completed" | "all";
export type TaskSort = "board" | "due" | "priority" | "updated";
export type LabelTone = "neutral" | "accent" | "success" | "warning" | "danger";
export type TaskLinkKind =
  | "unspecified"
  | "message"
  | "room"
  | "document_room"
  | "forum_post"
  | "external_url";
export type NotificationKind =
  | "unspecified"
  | "assigned"
  | "mentioned"
  | "commented"
  | "completed"
  | "project_access";
export type ProjectAccessReason =
  | "visibility"
  | "membership"
  | "project_deleted";
export type ProjectAccessChange = "granted" | "revoked";
export type ProjectEventType =
  | "unspecified"
  | "project_updated"
  | "project_deleted"
  | "section_created"
  | "section_updated"
  | "section_deleted"
  | "label_created"
  | "label_updated"
  | "label_deleted"
  | "task_created"
  | "task_updated"
  | "task_moved"
  | "task_deleted"
  | "comment_created"
  | "comment_updated"
  | "comment_deleted";

export const PRIORITY_ORDER: Record<TaskPriority, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  urgent: 4,
};

export const LABEL_TONES: readonly LabelTone[] = [
  "neutral",
  "accent",
  "success",
  "warning",
  "danger",
];

export const SECTION_KINDS: readonly Exclude<SectionKind, "unspecified">[] = [
  "todo",
  "in_progress",
  "done",
];

export const PROJECT_ROLES: readonly Exclude<ProjectRole, "unspecified">[] = [
  "viewer",
  "editor",
  "lead",
];

export const TASK_PRIORITIES: readonly TaskPriority[] = [
  "none",
  "low",
  "medium",
  "high",
  "urgent",
];

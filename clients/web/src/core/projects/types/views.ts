/* ---------------- views / responses ---------------- */

/* Project workspace views, sync snapshots, enriched task views, and activity entries. */
import type {
  ChecklistItem,
  Label,
  Project,
  ProjectMember,
  ProjectSection,
  Task,
  TaskAttachment,
  TaskLink,
  TaskWatcher,
} from "./entities.ts";
import type { ProjectEventType } from "./enums.ts";
import type { ProjectEvent } from "./events.ts";
import type { CallerPermissions } from "./permissions.ts";

export interface ProjectView {
  project: Project;
  callerPermissions: CallerPermissions;
  sections: ProjectSection[];
  labels: Label[];
  members: ProjectMember[];
  activitySeq: number;
  unreadNotificationCount?: number;
}

export interface ProjectSyncSnapshot {
  project: Project;
  sections: ProjectSection[];
  labels: Label[];
  callerPermissions?: CallerPermissions;
  activitySeq?: number;
}

export interface TaskSummary extends Task {
  labels?: Label[];
  checklistTotal?: number;
  checklistDone?: number;
  commentCount?: number;
  attachmentCount?: number;
  linkCount?: number;
  watching?: boolean;
  watcherCount?: number;
}

export interface TaskDetail extends Task {
  labels: Label[];
  checklist: ChecklistItem[];
  links: TaskLink[];
  attachments: TaskAttachment[];
  watching: boolean;
  watcherCount?: number;
  watchers?: TaskWatcher[];
  commentCount: number;
  callerPermissions?: CallerPermissions;
}

/** Alias used by UI surfaces that treat the enriched record as Task. */
export type ProjectTask = Task;

export interface TaskActivityEntry {
  projectId: string;
  seq: number;
  actorId: string;
  actorName?: string;
  eventType: ProjectEventType;
  taskId?: string;
  commentId?: string;
  payload?: ProjectEvent;
  createdAt: string;
}

/* Project Management domain entities and server-enriched task variants. */
import type {
  LabelTone,
  NotificationKind,
  ProjectRole,
  ProjectStatus,
  ProjectVisibility,
  SectionKind,
  TaskLinkKind,
  TaskPriority,
} from "./enums.ts";
import type { CallerPermissions } from "./permissions.ts";

export interface Project {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  descriptionMarkdown: string;
  visibility: Exclude<ProjectVisibility, "unspecified">;
  leadId: string;
  status: Exclude<ProjectStatus, "unspecified">;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  deletedAt?: string;
  activitySeq: number;
  openTaskCount?: number;
  memberCount?: number;
  /** Lead display fields resolved for list/home cards (optional enrichment). */
  leadName?: string;
  leadHandle?: string;
  /** Server-derived effective permissions for the caller (may be absent on
   * project list rows; GetProject/ProjectView always carries them). */
  callerPermissions?: CallerPermissions;
}

export interface ProjectSection {
  id: string;
  projectId: string;
  name: string;
  kind: Exclude<SectionKind, "unspecified">;
  rank: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Label {
  id: string;
  projectId: string;
  name: string;
  tone: LabelTone;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type ProjectLabel = Label;

export interface Task {
  id: string;
  projectId: string;
  projectKey?: string;
  sectionId: string;
  number: number;
  taskRef?: string;
  title: string;
  descriptionMarkdown: string;
  assigneeId: string | null;
  priority: TaskPriority;
  /** Calendar date `YYYY-MM-DD` (no timezone) or null. */
  dueDate: string | null;
  labelIds: string[];
  createdBy: string;
  completedAt: string | null;
  rank: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  /** Per-caller watch state (from Task proto). */
  watching?: boolean;
}

export interface ChecklistItem {
  id: string;
  taskId: string;
  text: string;
  done: boolean;
  rank: string;
  version: number;
  /** Parent task version after this mutation (when returned by write RPCs). */
  taskVersion?: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorId: string;
  authorName?: string;
  authorHandle?: string;
  bodyMarkdown: string;
  clientCommentId?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  editedAt?: string;
  deletedAt?: string;
  /** Server tombstone marker when the author account was deleted. */
  anonymous?: boolean;
}

export interface TaskAttachment {
  id: string;
  taskId: string;
  attachmentId: string;
  filename: string;
  mimeType?: string;
  sizeBytes?: number;
  url?: string;
  addedBy?: string;
  createdAt: string;
  createdBy?: string;
  /** Parent task version after the binding mutation (when returned). */
  taskVersion?: number;
}

export interface TaskLink {
  id: string;
  taskId: string;
  kind: Exclude<TaskLinkKind, "unspecified">;
  refId?: string;
  url?: string;
  /** Live resolution result; false when target missing or inaccessible. */
  accessible: boolean;
  /** Display title/snippet/host — never stored, resolved server-side. */
  title?: string;
  snippet?: string;
  subtitle?: string;
  roomId?: string;
  authorName?: string;
  createdAt: string;
  createdBy: string;
  /** Parent task version after link creation (when returned). */
  taskVersion?: number;
}

/** Response shape for task-child mutations that bump the parent task version. */
export interface TaskVersionedResponse {
  taskVersion?: number;
}

export interface TaskWatcher {
  userId: string;
  displayName?: string;
  handle?: string;
}

export interface TaskWatchState {
  taskId: string;
  watching: boolean;
  watcherCount?: number;
  watchers?: TaskWatcher[];
}

export interface ProjectMember {
  projectId: string;
  userId: string;
  role: Exclude<ProjectRole, "unspecified">;
  displayName?: string;
  handle?: string;
  avatarUrl?: string;
  joinedAt: string;
}

export interface Notification {
  id: string;
  userId?: string;
  workspaceId: string;
  kind: NotificationKind;
  projectId: string;
  taskId?: string;
  commentId?: string;
  actorId: string;
  actorName?: string;
  actorHandle?: string;
  createdAt: string;
  readAt?: string;
  version: number;
  /** Optional server-resolved preview fields for the inbox list. */
  projectKey?: string;
  projectName?: string;
  taskTitle?: string;
  taskNumber?: number;
  snippet?: string;
}

export interface NotificationSummary {
  unreadCount: number;
  latestNotification?: Notification;
}

export interface NotificationsSummary {
  unreadCount: number;
}

export interface ProjectAccessChanged {
  projectId: string;
  workspaceId: string;
  access: "granted" | "revoked";
  reason: "visibility" | "membership" | "project_deleted";
}

export interface TaskRefResult {
  taskId: string;
  accessible: boolean;
  /** Only present when accessible (proto ResolveTaskRefItem.task). */
  task?: Task;
  /** Flattened convenience fields derived from `task`. */
  projectId?: string;
  projectKey?: string;
  number?: number;
  taskRef?: string;
  title?: string;
  sectionKind?: Exclude<SectionKind, "unspecified">;
  completed?: boolean;
  assigneeId?: string | null;
  dueDate?: string | null;
  priority?: TaskPriority;
}

export interface TaskSearchHit extends Task {
  projectName?: string;
  projectKey: string;
  score: number;
  snippet?: string;
  labelNames?: string[];
}

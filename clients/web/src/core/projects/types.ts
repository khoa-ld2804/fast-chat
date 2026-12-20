/* Project Management (PM v1) domain + RPC-shaped types and hard limits.
 * Pure TS: no Qwik/DOM/proto imports. Mirrors docs/13-project-management.md and
 * docs/10 §3.13; field names are camelCase proto shapes with ISO timestamps. */

/* ---------------- limits (docs/13 §3, docs/10 §3.13) ---------------- */

export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;
export const PROJECT_KEY_MIN = 2;
export const PROJECT_KEY_MAX = 6;
export const PROJECT_NAME_MAX = 80;
export const PROJECT_DESCRIPTION_MAX_BYTES = 4000;
export const PROJECTS_PER_WORKSPACE_MAX = 200;
export const PROJECT_MEMBERS_MAX = 500;
export const PROJECT_LEAD_DEFAULT_ID = "alex";

export const SECTION_NAME_MAX = 48;
export const PROJECT_SECTIONS_MAX = 20;
export const LABEL_NAME_MAX = 24;
export const PROJECT_LABELS_MAX = 50;
export const TASK_LABELS_MAX = 5;
export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX_BYTES = 16384;
export const TASKS_PER_PROJECT_MAX = 5000;
export const CHECKLIST_TEXT_MAX = 200;
export const CHECKLIST_PER_TASK_MAX = 50;
export const COMMENT_BODY_MAX_BYTES = 4000;
export const TASK_ATTACHMENTS_MAX = 20;
export const TASK_LINKS_MAX = 20;
export const EXTERNAL_URL_MAX_BYTES = 2048;
export const NOTIFICATIONS_PAGE_MAX = 100;
export const TASKS_PAGE_MAX = 200;
export const SYNC_PAGE_MAX = 200;
export const TASK_REFS_MAX = 20;

export const DEFAULT_SECTION_NAMES = [
  { name: "Backlog", kind: "todo" as const },
  { name: "To do", kind: "todo" as const },
  { name: "In progress", kind: "in_progress" as const },
  { name: "In review", kind: "in_progress" as const },
  { name: "Done", kind: "done" as const },
];

/* ---------------- enums (string unions, lowercase proto names) ---------------- */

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
export type ProjectAccessReason = "visibility" | "membership" | "project_deleted";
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

/* ---------------- entities ---------------- */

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

/* ---------------- effective permissions ---------------- */

/**
 * Effective caller permissions (derived server-side, never stored). The wire
 * layer may carry a bitmask or structured flags; adapters normalize to this
 * object for UI affordances.
 */
export interface CallerPermissions {
  view: boolean;
  editTasks: boolean;
  comment: boolean;
  manageSections: boolean;
  manageProject: boolean;
  manageMembers: boolean;
  deleteProject: boolean;
  moderateComments: boolean;
  watch: boolean;
  join: boolean;
  readAudit: boolean;
  isWorkspaceAdmin: boolean;
  /** Caller's explicit project role, or null for implicit viewers/admins. */
  role: Exclude<ProjectRole, "unspecified"> | null;
}

/* ---------------- views / responses ---------------- */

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

export interface ProjectEvent {
  version?: number;
  projectId: string;
  seq: number;
  type: ProjectEventType;
  sentAtMs?: number;
  project?: Project;
  section?: ProjectSection;
  label?: Label;
  task?: Task;
  comment?: TaskComment;
  taskDeleted?: {
    taskId: string;
    projectId?: string;
    version?: number;
    deletedAtMs?: number;
    deletedAt?: string;
  };
  sectionDeleted?: {
    id: string;
    projectId?: string;
    version?: number;
    targetSectionId?: string;
  };
  labelDeleted?: { id: string; projectId?: string; version?: number };
}

export interface ProjectMeta {
  projectId: string;
  activitySeq: number;
  updatedAt?: string;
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

/* ---------------- RPC requests / responses ---------------- */

export type EmptyResponse = Record<string, never>;

export interface CreateProjectRequest {
  clientRequestId: string;
  workspaceId: string;
  name: string;
  key?: string;
  descriptionMarkdown?: string;
  visibility?: Exclude<ProjectVisibility, "unspecified">;
}

export interface GetProjectRequest {
  projectId: string;
}

export interface ListProjectsRequest {
  workspaceId: string;
  includeArchived?: boolean;
  cursor?: string;
  limit?: number;
}

export interface ListProjectsResponse {
  projects: Project[];
  nextCursor?: string;
}

export interface UpdateProjectRequest {
  projectId: string;
  baseVersion: number;
  clientRequestId: string;
  name?: string;
  descriptionMarkdown?: string;
  visibility?: Exclude<ProjectVisibility, "unspecified">;
  leadId?: string;
}

export interface VersionedRequest {
  projectId?: string;
  baseVersion: number;
  clientRequestId: string;
}

export interface ArchiveProjectRequest {
  projectId: string;
  baseVersion: number;
  clientRequestId: string;
}

export interface DeleteProjectRequest {
  projectId: string;
  baseVersion: number;
  clientRequestId: string;
  confirmKey: string;
}

export interface JoinProjectRequest {
  projectId: string;
  clientRequestId: string;
}

export interface ListProjectMembersRequest {
  projectId: string;
}

export interface ListProjectMembersResponse {
  members: ProjectMember[];
}

export interface SetProjectMemberRequest {
  projectId: string;
  userId: string;
  role: Exclude<ProjectRole, "unspecified">;
  clientRequestId: string;
}

export interface RemoveProjectMemberRequest {
  projectId: string;
  userId: string;
  clientRequestId: string;
}

export interface CreateSectionRequest {
  projectId: string;
  name: string;
  kind: Exclude<SectionKind, "unspecified">;
  afterSectionId?: string | null;
  clientRequestId: string;
}

export interface UpdateSectionRequest {
  sectionId: string;
  baseVersion: number;
  clientRequestId: string;
  name?: string;
  kind?: Exclude<SectionKind, "unspecified">;
}

export interface MoveSectionRequest {
  sectionId: string;
  baseVersion: number;
  clientRequestId: string;
  afterSectionId?: string | null;
}

export interface DeleteSectionRequest {
  sectionId: string;
  baseVersion: number;
  clientRequestId: string;
  targetSectionId?: string;
}

export interface CreateLabelRequest {
  projectId: string;
  name: string;
  tone: LabelTone;
  clientRequestId: string;
}

export interface UpdateLabelRequest {
  labelId: string;
  baseVersion: number;
  clientRequestId: string;
  name?: string;
  tone?: LabelTone;
}

export interface DeleteLabelRequest {
  labelId: string;
  clientRequestId: string;
}

export interface CreateTaskRequest {
  clientRequestId: string;
  clientTaskId?: string;
  projectId: string;
  sectionId?: string;
  title: string;
  descriptionMarkdown?: string;
  assigneeId?: string | null;
  priority?: TaskPriority;
  dueDate?: string | null;
  labelIds?: string[];
}

export interface GetTaskRequest {
  taskId: string;
}

export interface ListTasksRequest {
  projectId: string;
  sectionId?: string;
  assigneeId?: string;
  labelId?: string;
  priority?: TaskPriority;
  status?: TaskStatusFilter;
  dueBefore?: string;
  dueAfter?: string;
  sort?: TaskSort;
  cursor?: string;
  limit?: number;
}

export interface ListTasksResponse {
  tasks: TaskSummary[];
  nextCursor?: string;
}

export interface ListMyTasksRequest {
  workspaceId?: string;
  status?: TaskStatusFilter;
  cursor?: string;
  limit?: number;
}

export interface ListMyTasksResponse {
  tasks: TaskSummary[];
  nextCursor?: string;
}

export interface UpdateTaskRequest {
  taskId: string;
  baseVersion: number;
  clientRequestId: string;
  title?: string;
  descriptionMarkdown?: string;
  assigneeId?: string | null;
  clearAssignee?: boolean;
  priority?: TaskPriority;
  dueDate?: string | null;
  clearDueDate?: boolean;
  labelIds?: string[];
  clearLabels?: boolean;
}

export interface MoveTaskRequest {
  taskId: string;
  baseVersion: number;
  clientRequestId: string;
  targetSectionId: string;
  afterTaskId?: string | null;
}

export interface DeleteTaskRequest {
  taskId: string;
  baseVersion: number;
  clientRequestId: string;
}

export interface ToggleTaskWatchRequest {
  taskId: string;
  watching: boolean;
  clientRequestId: string;
}

export interface AddChecklistItemRequest {
  taskId: string;
  text: string;
  clientRequestId: string;
}

export interface UpdateChecklistItemRequest {
  itemId: string;
  baseVersion: number;
  clientRequestId: string;
  text?: string;
  done?: boolean;
}

export interface DeleteChecklistItemRequest {
  itemId: string;
  baseVersion: number;
  clientRequestId: string;
}

export interface ListTaskCommentsRequest {
  taskId: string;
  cursor?: string;
  limit?: number;
}

export interface ListTaskCommentsResponse {
  comments: TaskComment[];
  nextCursor?: string;
}

export interface CreateTaskCommentRequest {
  taskId: string;
  bodyMarkdown: string;
  clientCommentId?: string;
  clientRequestId: string;
}

export interface UpdateTaskCommentRequest {
  commentId: string;
  baseVersion: number;
  clientRequestId: string;
  bodyMarkdown: string;
}

export interface DeleteTaskCommentRequest {
  commentId: string;
  baseVersion: number;
  clientRequestId: string;
}

export interface BindTaskAttachmentRequest {
  taskId: string;
  attachmentId: string;
  clientRequestId: string;
}

export interface UnbindTaskAttachmentRequest {
  taskId: string;
  attachmentId: string;
  clientRequestId: string;
}

export interface AddTaskLinkRequest {
  taskId: string;
  kind: Exclude<TaskLinkKind, "unspecified">;
  refId?: string;
  url?: string;
  clientRequestId: string;
}

export interface RemoveTaskLinkRequest {
  linkId: string;
  clientRequestId: string;
}

export interface CreateTaskFromMessageRequest {
  messageId: string;
  projectId: string;
  sectionId?: string;
  clientRequestId: string;
  clientTaskId?: string;
}

export interface ResolveTaskRefsRequest {
  taskIds: string[];
}

export interface ResolveTaskRefsResponse {
  results: TaskRefResult[];
}

export interface SyncProjectRequest {
  projectId: string;
  afterSeq: number;
  limit?: number;
}

export interface SyncProjectResponse {
  events: ProjectEvent[];
  nextSeq: number;
  hasMore: boolean;
  fullSnapshot: boolean;
  snapshot?: ProjectSyncSnapshot;
}

export interface ListNotificationsRequest {
  workspaceId?: string;
  unreadOnly?: boolean;
  cursor?: string;
  limit?: number;
}

export interface ListNotificationsResponse {
  notifications: Notification[];
  unreadCount: number;
  nextCursor?: string;
}

export interface MarkNotificationsReadRequest {
  ids?: string[];
  all?: boolean;
  throughCreatedAt?: string;
}

export interface SearchTasksRequest {
  query: string;
  workspaceId?: string;
  projectId?: string;
  limit?: number;
  cursor?: string;
}

export interface SearchTasksResponse {
  tasks: TaskSearchHit[];
  nextCursor?: string;
}

/* ---------------- typed error contract ---------------- */

export type ProjectErrorCode =
  | "invalid_argument"
  | "not_found"
  | "permission_denied"
  | "already_exists"
  | "failed_precondition"
  | "aborted"
  | "resource_exhausted"
  | "unauthenticated"
  | "unavailable"
  | "internal";

export interface ProjectError {
  code: ProjectErrorCode;
  reason: string;
  message: string;
  field?: string;
  limit?: number;
  currentRevision?: number;
  retryable?: boolean;
  retryAfterMs?: number;
}

export const PROJECT_ERROR_REASONS = {
  invalidProjectKey: "invalid_project_key",
  invalidProjectName: "invalid_project_name",
  invalidDescription: "invalid_description",
  invalidVisibility: "invalid_visibility",
  projectKeyExists: "project_key_exists",
  projectLimitReached: "project_limit_reached",
  memberLimitReached: "member_limit_reached",
  lastLeadRequired: "last_lead_required",
  invalidRole: "invalid_role",
  notWorkspaceMember: "not_workspace_member",
  confirmKeyMismatch: "invalid_confirm_key",
  sectionNotFound: "section_not_found",
  sectionLimitReached: "section_limit_reached",
  sectionNameExists: "section_name_exists",
  invalidSectionName: "invalid_section_name",
  invalidSectionKind: "invalid_section_kind",
  lastSectionRequired: "last_section_required",
  sectionNotEmpty: "section_not_empty",
  invalidLabels: "invalid_labels",
  labelLimitReached: "label_limit_reached",
  labelNameExists: "label_name_exists",
  invalidLabelName: "invalid_label_name",
  invalid_label_tone: "invalid_label_tone",
  checklistNotFound: "checklist_not_found",
  invalidTaskTitle: "invalid_task_title",
  invalidTaskDescription: "invalid_task_description",
  taskLimitReached: "task_limit_reached",
  invalidPriority: "invalid_priority",
  invalidDueDate: "invalid_due_date",
  invalidAssignee: "invalid_assignee",
  tooManyLabels: "too_many_labels",
  checklistLimitReached: "checklist_limit_reached",
  invalidChecklistText: "invalid_checklist_text",
  invalidCommentBody: "invalid_comment_body",
  notCommentAuthor: "not_comment_author",
  commentDeleted: "comment_deleted",
  attachmentLimitReached: "attachment_limit_reached",
  linkLimitReached: "link_limit_reached",
  invalidLinkUrl: "invalid_link_url",
  versionConflict: "version_conflict",
  conflict: "conflict",
  projectPermissionDenied: "project_permission_denied",
  projectNotFound: "project_not_found",
  taskNotFound: "task_not_found",
  labelNotFound: "label_not_found",
  commentNotFound: "comment_not_found",
  linkNotFound: "link_not_found",
  attachmentNotFound: "attachment_not_found",
  notificationNotFound: "notification_not_found",
} as const;

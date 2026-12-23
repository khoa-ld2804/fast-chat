/* RPC-shaped request and response payloads for the Projects API. */
import type {
  Notification,
  Project,
  ProjectMember,
  TaskComment,
  TaskRefResult,
  TaskSearchHit,
} from "./entities.ts";
import type {
  LabelTone,
  ProjectRole,
  ProjectVisibility,
  SectionKind,
  TaskLinkKind,
  TaskPriority,
  TaskSort,
  TaskStatusFilter,
} from "./enums.ts";
import type { ProjectEvent } from "./events.ts";
import type { ProjectSyncSnapshot, TaskSummary } from "./views.ts";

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

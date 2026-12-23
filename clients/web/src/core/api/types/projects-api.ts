/* Project management RPC client surface (docs/13 §6). */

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
  NotificationsSummary,
  Project,
  ProjectMember,
  ProjectSection,
  ProjectView,
  RemoveProjectMemberRequest,
  RemoveTaskLinkRequest,
  ResolveTaskRefsRequest,
  ResolveTaskRefsResponse,
  SetProjectMemberRequest,
  SyncProjectRequest,
  SyncProjectResponse,
  Task,
  TaskAttachment,
  TaskComment,
  TaskDetail,
  TaskLink,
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
} from "../../projects/types";
import type { EmptyResponse } from "./common";

/** Proto-shaped `ProjectService` client surface; field names mirror
 * proto/chat/v1/chat.proto (camelCase, ISO timestamps, numbers for int64). */
export interface ProjectApi {
  createProject(req: CreateProjectRequest): Promise<Project>;
  getProject(req: GetProjectRequest): Promise<ProjectView>;
  listProjects(req: ListProjectsRequest): Promise<ListProjectsResponse>;
  updateProject(req: UpdateProjectRequest): Promise<Project>;
  archiveProject(req: ArchiveProjectRequest): Promise<Project>;
  unarchiveProject(req: ArchiveProjectRequest): Promise<Project>;
  deleteProject(req: DeleteProjectRequest): Promise<EmptyResponse>;
  joinProject(req: JoinProjectRequest): Promise<ProjectMember>;
  listProjectMembers(
    req: ListProjectMembersRequest,
  ): Promise<ListProjectMembersResponse>;
  setProjectMember(req: SetProjectMemberRequest): Promise<ProjectMember>;
  removeProjectMember(req: RemoveProjectMemberRequest): Promise<EmptyResponse>;

  createSection(req: CreateSectionRequest): Promise<ProjectSection>;
  updateSection(req: UpdateSectionRequest): Promise<ProjectSection>;
  moveSection(req: MoveSectionRequest): Promise<ProjectSection>;
  deleteSection(req: DeleteSectionRequest): Promise<EmptyResponse>;
  createLabel(req: CreateLabelRequest): Promise<Label>;
  updateLabel(req: UpdateLabelRequest): Promise<Label>;
  deleteLabel(req: DeleteLabelRequest): Promise<EmptyResponse>;

  createTask(req: CreateTaskRequest): Promise<Task>;
  getTask(req: GetTaskRequest): Promise<TaskDetail>;
  listTasks(req: ListTasksRequest): Promise<ListTasksResponse>;
  listMyTasks(req: ListMyTasksRequest): Promise<ListMyTasksResponse>;
  updateTask(req: UpdateTaskRequest): Promise<Task>;
  moveTask(req: MoveTaskRequest): Promise<Task>;
  deleteTask(req: DeleteTaskRequest): Promise<EmptyResponse>;
  toggleTaskWatch(req: ToggleTaskWatchRequest): Promise<TaskWatchState>;

  addChecklistItem(req: AddChecklistItemRequest): Promise<ChecklistItem>;
  updateChecklistItem(req: UpdateChecklistItemRequest): Promise<ChecklistItem>;
  deleteChecklistItem(
    req: DeleteChecklistItemRequest,
  ): Promise<TaskVersionedResponse>;
  listTaskComments(
    req: ListTaskCommentsRequest,
  ): Promise<ListTaskCommentsResponse>;
  createTaskComment(req: CreateTaskCommentRequest): Promise<TaskComment>;
  updateTaskComment(req: UpdateTaskCommentRequest): Promise<TaskComment>;
  deleteTaskComment(req: DeleteTaskCommentRequest): Promise<TaskComment>;
  bindTaskAttachment(req: BindTaskAttachmentRequest): Promise<TaskAttachment>;
  unbindTaskAttachment(
    req: UnbindTaskAttachmentRequest,
  ): Promise<TaskVersionedResponse>;
  addTaskLink(req: AddTaskLinkRequest): Promise<TaskLink>;
  removeTaskLink(req: RemoveTaskLinkRequest): Promise<TaskVersionedResponse>;

  createTaskFromMessage(req: CreateTaskFromMessageRequest): Promise<Task>;
  resolveTaskRefs(
    req: ResolveTaskRefsRequest,
  ): Promise<ResolveTaskRefsResponse>;
  syncProject(req: SyncProjectRequest): Promise<SyncProjectResponse>;

  listNotifications(
    req: ListNotificationsRequest,
  ): Promise<ListNotificationsResponse>;
  markNotificationsRead(
    req: MarkNotificationsReadRequest,
  ): Promise<NotificationsSummary>;
}

/* Shared Qwik action contracts + view types for project workspace components. */
import type { QRL } from "@qwik.dev/core";
import type {
  ChecklistItem,
  Label,
  LabelTone,
  Project,
  ProjectSection,
  SectionKind,
  TaskComment,
  TaskLinkKind,
  TaskPriority,
  TaskSort,
  UpdateTaskRequest,
} from "~/core/projects/types.ts";
import type { TaskFilter } from "~/core/projects/selectors.ts";
import type { ProjectViewMode } from "./ui";

export type TaskPatch = Omit<UpdateTaskRequest, "taskId" | "baseVersion" | "clientRequestId">;

export interface ProjectConflictView {
  entity: string;
  entityId?: string;
  message: string;
  currentVersion?: number;
  baseVersion?: number;
}

export interface ActionResultLike {
  ok: boolean;
  field?: string;
  message?: string;
}

export interface CreateTaskResult extends ActionResultLike {
  taskId?: string;
}

export interface CreateTaskDraft {
  title: string;
  sectionId?: string;
  descriptionMarkdown?: string;
  assigneeId?: string | null;
  priority?: TaskPriority;
  dueDate?: string | null;
  labelIds?: string[];
  /** When true, open the created task's detail panel. */
  open?: boolean;
}

export interface ProjectWorkspaceActions {
  setView$: QRL<(view: ProjectViewMode) => void>;
  setActivity$: QRL<(activity: boolean) => void>;
  openTask$: QRL<(taskId: string | null) => void>;
  setFilter$: QRL<(patch: Partial<TaskFilter>) => void>;
  resetFilter$: QRL<() => void>;
  setSort$: QRL<(sort: TaskSort) => void>;
  createTask$: QRL<(draft: CreateTaskDraft) => Promise<CreateTaskResult>>;
  updateTask$: QRL<(taskId: string, patch: TaskPatch, baseVersion?: number) => void>;
  moveTask$: QRL<(taskId: string, targetSectionId: string, afterTaskId?: string | null) => void>;
  deleteTask$: QRL<(taskId: string) => void>;
  toggleWatch$: QRL<(taskId: string, watching: boolean) => void>;
  createSection$: QRL<(name: string, kind: Exclude<SectionKind, "unspecified">, afterSectionId?: string | null) => Promise<ActionResultLike>>;
  updateSection$: QRL<(sectionId: string, patch: { name?: string; kind?: Exclude<SectionKind, "unspecified"> }, baseVersion: number) => Promise<ActionResultLike>>;
  moveSection$: QRL<(sectionId: string, afterSectionId: string | null) => void>;
  deleteSection$: QRL<(sectionId: string, targetSectionId?: string) => Promise<ActionResultLike>>;
  createLabel$: QRL<(name: string, tone: LabelTone) => Promise<ActionResultLike>>;
  addChecklist$: QRL<(taskId: string, text: string) => void>;
  updateChecklist$: QRL<(itemId: string, patch: { text?: string; done?: boolean }, baseVersion: number) => void>;
  deleteChecklist$: QRL<(itemId: string) => void>;
  createComment$: QRL<(taskId: string, bodyMarkdown: string) => void>;
  updateComment$: QRL<(commentId: string, bodyMarkdown: string, baseVersion: number) => void>;
  deleteComment$: QRL<(commentId: string, baseVersion: number) => void>;
  addLink$: QRL<(taskId: string, input: { kind: Exclude<TaskLinkKind, "unspecified">; refId?: string; url?: string }) => void>;
  removeLink$: QRL<(linkId: string) => void>;
  unbindAttachment$: QRL<(taskId: string, attachmentId: string) => void>;
  createProject$: QRL<
    (
      input: {
        name: string;
        key?: string;
        descriptionMarkdown?: string;
        visibility: "workspace" | "private";
      },
    ) => Promise<CreateTaskResult>
  >;
  updateProject$: QRL<(patch: { name?: string; descriptionMarkdown?: string; visibility?: "workspace" | "private"; leadId?: string }, baseVersion: number) => Promise<ActionResultLike>>;
  archiveProject$: QRL<(projectId: string, archive: boolean) => Promise<ActionResultLike>>;
  deleteProject$: QRL<(projectId: string, confirmKey: string) => Promise<ActionResultLike>>;
  setMember$: QRL<(userId: string, role: "viewer" | "editor" | "lead") => Promise<ActionResultLike>>;
  removeMember$: QRL<(userId: string) => Promise<ActionResultLike>>;
  uploadAttachment$?: QRL<(taskId: string) => void>;
  navigate$: QRL<(href: string) => void>;
  refresh$: QRL<() => void>;
  dismissError$: QRL<() => void>;
  dismissConflict$: QRL<() => void>;
  loadMoreComments$: QRL<() => void>;
  toast$: QRL<(message: string, tone?: "info" | "success" | "danger") => void>;
}

export interface ProjectWorkspaceModel {
  project: Project;
  sections: ProjectSection[];
  labels: Label[];
  tasks: import("~/core/projects/types.ts").TaskSummary[];
  /** Present only when a task is open. */
  selectedTask: import("~/core/projects/types.ts").TaskDetail | null;
  selectedTaskId: string | null;
  comments: TaskComment[];
  commentsNextCursor?: string;
  tasksNextCursor?: string;
  canLoadMoreComments?: boolean;
}

export interface ProjectWorkspaceUiState {
  view: ProjectViewMode;
  activity: boolean;
  filter: TaskFilter;
  sort: TaskSort;
  today: string;
  viewerId: string;
  viewerName: string;
  searchResults?: readonly import("~/core/projects/types.ts").TaskSearchHit[];
  searchQuery?: string;
}

export type ChecklistUpdate = { item: ChecklistItem; patch: { text?: string; done?: boolean } };

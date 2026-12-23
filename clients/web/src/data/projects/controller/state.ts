/* Projects controller immutable snapshot, loading/conflict state, and initial snapshot factory. */
import type { ChatApi } from "../../../core/api/types.ts";
import {
  DEFAULT_TASK_FILTER,
  type TaskFilter,
} from "../../../core/projects/selectors.ts";
import type {
  Notification,
  Project,
  ProjectError,
  ProjectView,
  TaskComment,
  TaskDetail,
  TaskSearchHit,
  TaskSort,
  TaskSummary,
} from "../../../core/projects/types.ts";
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ProjectError };

export interface ProjectConflictState {
  entity: "project" | "task" | "section" | "label" | "comment" | "checklist";
  entityId?: string;
  message: string;
  currentVersion?: number;
  baseVersion?: number;
}

export interface ProjectsLoadingState {
  projects: boolean;
  project: boolean;
  tasks: boolean;
  task: boolean;
  comments: boolean;
  myTasks: boolean;
  notifications: boolean;
  saving: boolean;
  search: boolean;
}

export interface ProjectsSnapshot {
  status: "idle" | "loading" | "ready" | "error";
  workspaceId: string;
  includeArchived: boolean;
  projects: Project[];
  projectsNextCursor?: string;
  activeProjectId: string | null;
  view: ProjectView | null;
  tasks: TaskSummary[];
  tasksNextCursor?: string;
  selectedTaskId: string | null;
  selectedTask: TaskDetail | null;
  comments: TaskComment[];
  commentsNextCursor?: string;
  myTasks: TaskSummary[];
  myTasksNextCursor?: string;
  notifications: Notification[];
  notificationsUnread: number;
  notificationsNextCursor?: string;
  filter: TaskFilter;
  sort: TaskSort;
  searchQuery: string;
  searchResults: TaskSearchHit[];
  searchNextCursor?: string;
  loading: ProjectsLoadingState;
  error: ProjectError | null;
  conflict: ProjectConflictState | null;
  /** Latest notification summary pushed over user channel. */
  notificationSummaryUnread?: number;
  /** True when realtime reported a gap being filled by SyncProject. */
  syncing: boolean;
}

export interface ProjectsControllerOptions {
  api: ChatApi;
  workspaceId?: string;
  /** Injectable clock/request-id generator for tests. */
  nextRequestId?: (prefix: string) => string;
}

export const MAX_TASK_PAGES = 25;

export function createInitialProjectsSnapshot(
  workspaceId = "chat",
): ProjectsSnapshot {
  return {
    status: "idle",
    workspaceId,
    includeArchived: false,
    projects: [],
    activeProjectId: null,
    view: null,
    tasks: [],
    selectedTaskId: null,
    selectedTask: null,
    comments: [],
    myTasks: [],
    notifications: [],
    notificationsUnread: 0,
    filter: { ...DEFAULT_TASK_FILTER },
    sort: "board",
    searchQuery: "",
    searchResults: [],
    loading: {
      projects: false,
      project: false,
      tasks: false,
      task: false,
      comments: false,
      myTasks: false,
      notifications: false,
      saving: false,
      search: false,
    },
    error: null,
    conflict: null,
    syncing: false,
  };
}

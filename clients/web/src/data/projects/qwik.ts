/* Qwik-facing Projects workspace adapter.
 * SSR-safe: controller + API handle are created in a client-only visible task
 * and exposed as NoSerialize signals; the serializable snapshot is mirrored
 * into a Qwik signal. Actions are QRL wrappers over the controller. */
import {
  $,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import type { ChatApi } from "../../core/api/types.ts";
import type {
  CreateProjectRequest,
  CreateSectionRequest,
  CreateTaskRequest,
  ProjectError,
  TaskSort,
} from "../../core/projects/types.ts";
import type { TaskFilter } from "../../core/projects/selectors.ts";
import { ensureMockApiSession, getMockApi } from "../api/qwik.ts";
import {
  ProjectsController,
  createInitialProjectsSnapshot,
  type ActionResult,
  type ProjectsControllerOptions,
  type ProjectsSnapshot,
} from "./controller.ts";

export function createProjectsController(
  api: ChatApi,
  options: Omit<ProjectsControllerOptions, "api"> = {},
): ProjectsController {
  return new ProjectsController({ api, ...options });
}

export interface ProjectsWorkspaceOptions {
  workspaceId?: string;
  projectId?: string;
  /** Optional pre-built API (tests/storybook); defaults to active app API. */
  api?: ChatApi;
  /** Extra request-id generator hook for deterministic tests. */
  nextRequestId?: (prefix: string) => string;
}

export interface ProjectsActions {
  loadProjects$: QRL<(includeArchived?: boolean) => Promise<ActionResult<import("../../core/projects/types.ts").Project[]>>>;
  createProject$: QRL<
    (
      input: Omit<CreateProjectRequest, "clientRequestId" | "workspaceId">,
    ) => Promise<ActionResult<import("../../core/projects/types.ts").Project>>
  >;
  openProject$: QRL<
    (
      projectId: string,
    ) => Promise<ActionResult<import("../../core/projects/types.ts").ProjectView>>
  >;
  refreshProject$: QRL<() => Promise<ActionResult<import("../../core/projects/types.ts").ProjectView>>>;
  closeProject$: QRL<() => void>;
  createTask$: QRL<
    (
      input: Omit<CreateTaskRequest, "clientRequestId">,
    ) => Promise<ActionResult<import("../../core/projects/types.ts").TaskSummary>>
  >;
  updateTask$: QRL<
    (
      taskId: string,
      patch: Omit<import("../../core/projects/types.ts").UpdateTaskRequest, "taskId" | "baseVersion" | "clientRequestId">,
    ) => Promise<ActionResult<import("../../core/projects/types.ts").TaskSummary>>
  >;
  moveTask$: QRL<
    (
      taskId: string,
      targetSectionId: string,
      afterTaskId: string | null,
    ) => Promise<ActionResult<import("../../core/projects/types.ts").TaskSummary>>
  >;
  deleteTask$: QRL<(taskId: string) => Promise<ActionResult<Record<string, never>>>>;
  selectTask$: QRL<(taskId: string | null) => Promise<void>>;
  createSection$: QRL<
    (
      input: Omit<CreateSectionRequest, "clientRequestId">,
    ) => Promise<ActionResult<import("../../core/projects/types.ts").ProjectSection>>
  >;
  createComment$: QRL<(taskId: string, bodyMarkdown: string) => Promise<void>>;
  setFilter$: QRL<(patch: Partial<TaskFilter>) => void>;
  setSort$: QRL<(sort: TaskSort) => void>;
  loadMyTasks$: QRL<(status?: "open" | "completed" | "all") => Promise<void>>;
  loadNotifications$: QRL<(unreadOnly?: boolean) => Promise<void>>;
  markNotificationsRead$: QRL<(ids?: string[]) => Promise<void>>;
  searchTasks$: QRL<(query: string, projectId?: string) => Promise<void>>;
  clearError$: QRL<() => void>;
  clearConflict$: QRL<() => void>;
}

export interface ProjectsWorkspace {
  snapshot: Signal<ProjectsSnapshot>;
  /** Non-serializable controller handle (undefined during SSR/hydration). */
  controller: Signal<NoSerialize<ProjectsController> | undefined>;
  actions: ProjectsActions;
}

/** Instantiate a ProjectsController bound to app auth/mock API and keep its
 * snapshot mirrored into `snapshot`. */
export function useProjectsWorkspace(
  options: ProjectsWorkspaceOptions = {},
): ProjectsWorkspace {
  const workspaceId = options.workspaceId ?? "chat";
  const initialProjectId = options.projectId;
  const snapshot = useSignal<ProjectsSnapshot>(
    createInitialProjectsSnapshot(workspaceId),
  );
  const controller = useSignal<NoSerialize<ProjectsController> | undefined>();
  const apiOverride = useSignal<NoSerialize<ChatApi> | undefined>(
    options.api ? noSerialize(options.api) : undefined,
  );
  const nextRequestIdOverride = useSignal<
    NoSerialize<((prefix: string) => string) | undefined> | undefined
  >(options.nextRequestId ? noSerialize(options.nextRequestId) : undefined);

  const actions: ProjectsActions = {
    loadProjects$: $((includeArchived?: boolean) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.loadProjects(workspaceId, includeArchived ?? c.getSnapshot().includeArchived);
    }),
    createProject$: $((input) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.createProject({ ...input, workspaceId });
    }),
    openProject$: $((projectId) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.openProject(projectId);
    }),
    refreshProject$: $(() => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.refreshProject();
    }),
    closeProject$: $(() => {
      controller.value?.closeProject();
    }),
    createTask$: $((input) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.createTask(input);
    }),
    updateTask$: $((taskId, patch) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.updateTask(taskId, patch);
    }),
    moveTask$: $((taskId, targetSectionId, afterTaskId) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.moveTask(taskId, targetSectionId, afterTaskId);
    }),
    deleteTask$: $((taskId) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.deleteTask(taskId);
    }),
    selectTask$: $(async (taskId) => {
      await controller.value?.selectTask(taskId);
    }),
    createSection$: $((input) => {
      const c = controller.value;
      if (!c) return Promise.resolve({ ok: false as const, error: notReadyError() });
      return c.createSection(input);
    }),
    createComment$: $(async (taskId, bodyMarkdown) => {
      await controller.value?.createComment(taskId, bodyMarkdown);
    }),
    setFilter$: $((patch) => {
      controller.value?.setFilter(patch);
    }),
    setSort$: $((sort) => {
      controller.value?.setSort(sort);
    }),
    loadMyTasks$: $(async (status) => {
      await controller.value?.loadMyTasks(workspaceId, status ?? "open");
    }),
    loadNotifications$: $(async (unreadOnly) => {
      await controller.value?.loadNotifications({ workspaceId, unreadOnly: unreadOnly ?? false });
    }),
    markNotificationsRead$: $(async (ids) => {
      await controller.value?.markNotificationsRead(ids ? { ids } : { all: true });
    }),
    searchTasks$: $(async (query, projectId) => {
      await controller.value?.searchTasks({
        query,
        workspaceId,
        ...(projectId ? { projectId } : {}),
      });
    }),
    clearError$: $(() => {
      controller.value?.clearError();
    }),
    clearConflict$: $(() => {
      controller.value?.clearConflict();
    }),
  };

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ cleanup }) => {
    const override = apiOverride.value as ChatApi | undefined;
    const api: ChatApi = override ?? getMockApi();
    if (!override) await ensureMockApiSession(api);
    const requestIdFn = nextRequestIdOverride.value as
      | ((prefix: string) => string)
      | undefined;
    const instance = createProjectsController(api, {
      workspaceId,
      ...(requestIdFn ? { nextRequestId: requestIdFn } : {}),
    });
    controller.value = noSerialize(instance);
    snapshot.value = instance.getSnapshot();
    const unsubscribe = instance.subscribe((next) => {
      snapshot.value = next;
    });
    let cancelled = false;
    void (async () => {
      await instance.loadProjects(workspaceId);
      if (cancelled) return;
      if (initialProjectId) await instance.openProject(initialProjectId);
      else snapshot.value = instance.getSnapshot();
    })();
    cleanup(() => {
      cancelled = true;
      unsubscribe();
      instance.dispose();
      controller.value = undefined;
    });
  });

  return { snapshot, controller, actions };
}

function notReadyError(): ProjectError {
  return {
    code: "unavailable",
    reason: "unavailable",
    message: "Projects are still loading",
    retryable: true,
  };
}

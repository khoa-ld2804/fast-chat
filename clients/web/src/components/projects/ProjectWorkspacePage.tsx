/* Thin Qwik container for /projects/[projectId]/: binds the projects adapter
 * (controller + snapshot) to URL query state and pure workspace views. */
import {
  $,
  component$,
  isBrowser,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import { useLocation } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { Toast } from "~/components/ui/Toast";
import type { TaskFilter } from "~/core/projects/selectors.ts";
import { parseProjectQuery, filterTasks, localDateIso } from "~/core/projects/selectors.ts";
import {
  isUnavailableError,
  readStoredView,
  writeLastProjectId,
  writeStoredView,
  defaultViewForViewport,
  errorCopy,
  dedupeById,
  type ProjectViewMode,
  type RailSection,
} from "./ui";
import { ProjectRail } from "./ProjectRail";
import { ProjectWorkspaceView } from "./ProjectWorkspaceView";
import type { ProjectWorkspaceActions, TaskPatch } from "./types";
import { newClientId } from "~/core/projects/version.ts";
import { useProjectsWorkspace } from "~/data/projects/qwik";
import type { ProjectsController } from "~/data/projects/controller.ts";
import { useAuth } from "~/data/auth/qwik";
import { useWorkspaceAdapter } from "~/data/workspace/qwik";
import { getMockApi } from "~/data/api/qwik";

export interface ProjectWorkspacePageProps {
  projectId?: string;
}

export const ProjectWorkspacePage = component$<ProjectWorkspacePageProps>((props) => {
  const location = useLocation();
  const projectId = props.projectId ?? location.params.projectId ?? "";
  const auth = useAuth();
  const workspace = useProjectsWorkspace({ projectId });
  const { snapshot, controller } = workspace;
  const wsAdapter = useWorkspaceAdapter();
  const activeWorkspaceId = useSignal(wsAdapter.snapshot.value.activeWorkspaceId || "chat");
  const requestedWs = useSignal("");

  const search = location.url?.search ?? "";
  const initialParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const initialRawView = initialParams.get("view");
  const initialActivity = initialParams.get("activity") === "1" || initialRawView === "activity";

  const viewMode = useSignal<ProjectViewMode>(
    initialRawView === "list"
      ? "list"
      : initialRawView === "timeline"
        ? "timeline"
        : "board",
  );
  const activity = useSignal<boolean>(initialActivity);
  const initialized = useSignal(false);
  const today = useSignal<string>(localDateIso());
  const toast = useSignal<{ message: string; tone: "info" | "success" | "danger" } | null>(null);

  const showToast = $((message: string, tone: "info" | "success" | "danger" = "info") => {
    toast.value = { message, tone };
    if (isBrowser) {
      window.setTimeout(() => {
        if (toast.value?.message === message) toast.value = null;
      }, 4200);
    }
  });

  /* ---------------- initial query hydration + client defaults ---------------- */
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!isBrowser) return;
    const ctrl = track(() => controller.value) as NoSerialize<ProjectsController> | undefined;
    const snap = track(() => snapshot.value);
    const wsId = track(() => wsAdapter.snapshot.value.activeWorkspaceId) || "chat";
    activeWorkspaceId.value = wsId;
    today.value = localDateIso();
    if (!ctrl) return;
    if (wsId && snap.workspaceId !== wsId && !snap.loading.projects && snap.status !== "idle") {
      if (requestedWs.value !== wsId) {
        requestedWs.value = wsId;
        initialized.value = false;
        void ctrl.loadProjects(wsId, false);
      }
      return;
    }
    if (initialized.value) return;
    if (!projectId || snap.status === "error" || (snap.view && snap.view.project.id === projectId)) {
      const normalizedSearch = search.replace(/priority=([^&]+)/, (_m, value: string) => `priority=${decodeURIComponent(value).toLowerCase()}`);
      const query = parseProjectQuery(normalizedSearch);
      if (projectId && snap.view?.project.id === projectId) {
        ctrl.setFilter(query.filter);
        ctrl.setSort(query.sort);
        const explicit =
          initialRawView === "list" || initialRawView === "timeline" || initialRawView === "board";
        if (!explicit) {
          const stored = readStoredView(projectId);
          if (stored) viewMode.value = stored;
          else viewMode.value = defaultViewForViewport(window.innerWidth);
        }
        if (query.taskId) void ctrl.selectTask(query.taskId);
        writeLastProjectId(projectId);
      }
      initialized.value = true;
    }
  });

  /* ---------------- mirror controller state into URL (replaceState) ---------------- */
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!isBrowser) return;
    const snap = track(() => snapshot.value);
    const mode = track(() => viewMode.value);
    const act = track(() => activity.value);
    if (!initialized.value || !snap.view) return;
    const params = new URLSearchParams();
    if (act) {
      params.set("activity", "1");
    } else if (mode !== "board") {
      params.set("view", mode);
    }
    if (snap.selectedTaskId) params.set("task", snap.selectedTaskId);
    if (snap.filter.assignee !== "any") params.set("assignee", snap.filter.assignee);
    if (snap.filter.priorities.length > 0) params.set("priority", snap.filter.priorities.join(","));
    if (snap.filter.labelIds.length > 0) params.set("label", snap.filter.labelIds.join(","));
    if (snap.filter.sectionKind !== "any") params.set("kind", snap.filter.sectionKind);
    if (snap.filter.due !== "any") params.set("due", snap.filter.due);
    if (snap.filter.status !== "open") params.set("status", snap.filter.status);
    if (snap.sort !== "board") params.set("sort", snap.sort);
    const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
    const current = `${window.location.pathname}${window.location.search}`;
    if (next !== current) {
      window.history.replaceState(window.history.state, "", next);
    }
  });

  const navigate = $((href: string) => {
    if (isBrowser) window.location.assign(href);
  });

  /* ---------------- actions ---------------- */
  const setView$ = $((view: ProjectViewMode) => {
    viewMode.value = view;
    activity.value = false;
    if (projectId) writeStoredView(projectId, view);
  });

  const setActivity$ = $((next: boolean) => {
    activity.value = next;
    if (next) void controller.value?.selectTask(null);
  });

  const openTask$ = $((taskId: string | null) => {
    const ctrl = controller.value;
    if (!ctrl) return;
    if (taskId) {
      void ctrl.selectTask(taskId).then((res) => {
        if (res && !res.ok) void showToast(errorCopy(res.error), "danger");
      });
    } else {
      void ctrl.selectTask(null);
    }
  });

  const setFilter$ = $((patch: Partial<TaskFilter>) => {
    activity.value = false;
    controller.value?.setFilter(patch);
  });

  const resetFilter$ = $(() => {
    activity.value = false;
    controller.value?.resetFilter();
  });

  const actions: ProjectWorkspaceActions = {
    setView$,
    setActivity$,
    openTask$,
    setFilter$,
    resetFilter$,
    setSort$: $((sort) => {
      controller.value?.setSort(sort);
    }),
    createTask$: $(async (draft) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.createTask({
        projectId,
        sectionId: draft.sectionId,
        title: draft.title,
        descriptionMarkdown: draft.descriptionMarkdown,
        assigneeId: draft.assigneeId ?? null,
        priority: draft.priority,
        dueDate: draft.dueDate ?? null,
        labelIds: draft.labelIds,
      });
      if (!result.ok) {
        return {
          ok: false,
          field: result.error.field,
          message: errorCopy(result.error),
        };
      }
      if (draft.open && result.data?.id) {
        void ctrl.selectTask(result.data.id);
      }
      void showToast(draft.open ? "Task created" : "Task added", "success");
      return { ok: true, taskId: result.data?.id };
    }),
    updateTask$: $(async (taskId: string, patch: TaskPatch, baseVersion?: number) => {
      const ctrl = controller.value;
      if (!ctrl) return;
      const result = await ctrl.updateTask(taskId, patch, baseVersion);
      if (!result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    moveTask$: $(async (taskId: string, targetSectionId: string, afterTaskId?: string | null) => {
      const ctrl = controller.value;
      if (!ctrl) return;
      const result = await ctrl.moveTask(taskId, targetSectionId, afterTaskId ?? null);
      if (!result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    deleteTask$: $(async (taskId: string) => {
      const ctrl = controller.value;
      if (!ctrl) return;
      const result = await ctrl.deleteTask(taskId);
      if (!result.ok) {
        void showToast(errorCopy(result.error), "danger");
        return;
      }
      void ctrl.selectTask(null);
      void showToast("Task deleted", "success");
    }),
    toggleWatch$: $(async (taskId: string, watching: boolean) => {
      const result = await controller.value?.toggleWatch(taskId, watching);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    createSection$: $(async (name, kind, afterSectionId) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.createSection({
        projectId,
        name,
        kind,
        afterSectionId: afterSectionId ?? null,
      });
      if (!result.ok) return { ok: false, field: result.error.field, message: errorCopy(result.error) };
      void showToast("Section added", "success");
      return { ok: true };
    }),
    updateSection$: $(async (sectionId, patch, baseVersion) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.updateSection({ sectionId, baseVersion, ...patch });
      if (!result.ok) return { ok: false, field: result.error.field, message: errorCopy(result.error) };
      return { ok: true };
    }),
    moveSection$: $(async (sectionId, afterSectionId) => {
      const result = await controller.value?.moveSection(sectionId, afterSectionId);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    deleteSection$: $(async (sectionId, targetSectionId) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.deleteSection(sectionId, targetSectionId);
      if (!result.ok) return { ok: false, message: errorCopy(result.error) };
      void showToast("Section deleted", "success");
      return { ok: true };
    }),
    createLabel$: $(async (name, tone) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.createLabel({ projectId, name, tone });
      if (!result.ok) return { ok: false, field: result.error.field, message: errorCopy(result.error) };
      return { ok: true };
    }),
    addChecklist$: $(async (taskId, text) => {
      const result = await controller.value?.addChecklistItem({ taskId, text });
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    updateChecklist$: $(async (itemId, patch, baseVersion) => {
      const result = await controller.value?.updateChecklistItem(itemId, patch, baseVersion);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    deleteChecklist$: $(async (itemId) => {
      const result = await controller.value?.deleteChecklistItem(itemId);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    createComment$: $(async (taskId, bodyMarkdown) => {
      const ctrl = controller.value;
      if (!ctrl) return;
      const result = await ctrl.createComment(taskId, bodyMarkdown, newClientId("ccmt"));
      if (!result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    updateComment$: $(async (commentId, bodyMarkdown, baseVersion) => {
      const result = await controller.value?.updateComment(commentId, bodyMarkdown, baseVersion);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    deleteComment$: $(async (commentId, baseVersion) => {
      const result = await controller.value?.deleteComment(commentId, baseVersion);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    addLink$: $(async (taskId, input) => {
      const result = await controller.value?.addTaskLink({ taskId, ...input });
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    removeLink$: $(async (linkId) => {
      const result = await controller.value?.removeTaskLink(linkId);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    unbindAttachment$: $(async (taskId, attachmentId) => {
      const result = await controller.value?.unbindAttachment(taskId, attachmentId);
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    uploadAttachment$: $(async (taskId: string) => {
      if (!isBrowser) return;
      const ctrl = controller.value;
      if (!ctrl) return;
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*,.pdf,.txt,.md,.csv,.zip";
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const api = getMockApi();
          const created = await api.attachments.createUpload({
            filename: file.name,
            contentType: file.type || "application/octet-stream",
            size: file.size,
          });
          await api.attachments.completeUpload({ attachmentId: created.attachmentId });
          const bound = await ctrl.bindAttachment({ taskId, attachmentId: created.attachmentId });
          if (!bound.ok) void showToast(errorCopy(bound.error), "danger");
          else void showToast(`Attached ${file.name}`, "success");
        } catch (error) {
          void showToast(error instanceof Error ? error.message : "Upload failed", "danger");
        }
      };
      input.click();
    }),
    createProject$: $(async (input) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.createProject({
        name: input.name,
        key: input.key,
        descriptionMarkdown: input.descriptionMarkdown,
        visibility: input.visibility,
      });
      if (!result.ok) {
        const reason = result.error.reason;
        const field =
          reason === "invalid_project_key" || reason === "duplicate_project_key"
            ? "key"
            : reason === "invalid_project_name"
              ? "name"
              : reason === "invalid_description"
                ? "description"
                : result.error.field;
        return { ok: false, field, message: errorCopy(result.error) };
      }
      writeLastProjectId(result.data.id);
      void showToast("Project created", "success");
      navigate(`/projects/${encodeURIComponent(result.data.id)}/`);
      return { ok: true, taskId: result.data.id };
    }),
    updateProject$: $(async (patch, baseVersion) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.updateProject(projectId, patch, baseVersion);
      if (!result.ok) return { ok: false, field: result.error.field, message: errorCopy(result.error) };
      void showToast("Project updated", "success");
      return { ok: true };
    }),
    archiveProject$: $(async (id, archive) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.archiveProject(id, archive);
      if (!result.ok) return { ok: false, message: errorCopy(result.error) };
      void showToast(archive ? "Project archived" : "Project unarchived", "success");
      return { ok: true };
    }),
    deleteProject$: $(async (id, confirmKey) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.deleteProject(id, confirmKey);
      if (!result.ok) return { ok: false, message: errorCopy(result.error) };
      void showToast("Project deleted", "success");
      navigate("/projects/");
      return { ok: true };
    }),
    setMember$: $(async (userId, role) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.setMember(projectId, { userId, role });
      if (!result.ok) return { ok: false, field: result.error.field, message: errorCopy(result.error) };
      return { ok: true };
    }),
    removeMember$: $(async (userId) => {
      const ctrl = controller.value;
      if (!ctrl) return { ok: false, message: "Projects are still loading" };
      const result = await ctrl.removeMember(projectId, userId);
      if (!result.ok) return { ok: false, message: errorCopy(result.error) };
      return { ok: true };
    }),
    refresh$: $(async () => {
      const result = await controller.value?.refreshProject();
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    dismissError$: $(() => controller.value?.clearError()),
    dismissConflict$: $(() => controller.value?.clearConflict()),
    loadMoreComments$: $(async () => {
      const result = await controller.value?.loadMoreComments();
      if (result && !result.ok) void showToast(errorCopy(result.error), "danger");
    }),
    toast$: $((message, tone) => showToast(message, tone)),
    navigate$: navigate,
  };

  const snap = snapshot.value;
  const viewerUser = auth.value.user;
  const project = snap.view?.project;
  const activeUnavailable =
    !project &&
    snap.status === "error" &&
    (isUnavailableError(snap.error) || !snap.loading.project);

  if (!project && activeUnavailable) {
    return (
      <div class="flex h-full min-h-0 w-full bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)]">
        <ProjectRail active={true} />
        <main class="flex min-h-0 flex-1 items-center justify-center p-6">
          <div class="flex max-w-[420px] flex-col items-center gap-3 rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-6 py-10 text-center">
            <span class="grid size-11 place-items-center rounded-[var(--radius-md)] bg-[var(--surface-2)] text-[var(--text-tertiary)]">
              <Icon name="folder" size={20} />
            </span>
            <h1 class="font-display text-[17px] font-semibold tracking-[-0.01em]">
              This project isn't available
            </h1>
            <p class="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              It may be private or removed.
            </p>
            <a
              href="/projects/"
              class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="arrow-left" size={13} />
              Back to Projects
            </a>
          </div>
        </main>
      </div>
    );
  }

  if (!project || !snap.view) {
    // Loading / stale-navigation shell.
    return (
      <div class="flex h-full min-h-0 w-full bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)]">
        <ProjectRail active={true} />
        <div class="flex min-h-0 flex-1 flex-col">
          <header class="flex h-[var(--header-h)] shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-4">
            <div class="pm-skeleton h-5 w-10 rounded-[var(--radius-sm)]" />
            <div class="pm-skeleton h-5 w-40 rounded-[var(--radius-sm)]" />
            <span class="ml-auto font-mono text-[11px] text-[var(--text-tertiary)]">Loading project…</span>
          </header>
          <div
            aria-busy="true"
            aria-label="Loading project"
            class="flex min-h-0 flex-1 gap-3 overflow-hidden p-4"
          >
            {[0, 1, 2].map((i) => (
              <div key={i} class="flex w-[288px] shrink-0 flex-col gap-2">
                <div class="pm-skeleton h-7 w-32 rounded-[var(--radius-sm)]" />
                {[0, 1, 2].map((j) => (
                  <div key={j} class="pm-skeleton h-[76px] rounded-[var(--radius-md)]" />
                ))}
              </div>
            ))}
          </div>
        </div>
        {snap.error ? (
          <div
            role="alert"
            class="fixed right-4 bottom-4 z-50 max-w-[360px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] px-3 py-2.5 text-[12.5px] text-[var(--text-primary)] shadow-[var(--shadow-2)]"
          >
            {errorCopy(snap.error)}
          </div>
        ) : null}
      </div>
    );
  }

  const resolvedView = snap.view;
  const selfMember = resolvedView.members.find(
    (m) =>
      (viewerUser?.handle && m.handle === viewerUser.handle) ||
      (viewerUser?.id && m.userId === viewerUser.id),
  );
  const viewer = {
    id: selfMember?.userId ?? viewerUser?.id ?? "alex",
    name: selfMember?.displayName || viewerUser?.displayName || viewerUser?.handle || "Alex",
  };
  const sections = dedupeById(resolvedView.sections);
  const labels = dedupeById(resolvedView.labels);
  const members = resolvedView.members.filter(
    (member, index, all) => all.findIndex((m) => m.userId === member.userId) === index,
  );
  const filter = snap.filter;
  const context = {
    sections,
    labels,
    viewerId: viewer.id,
    today: today.value,
  };
  const filtered = filterTasks(snap.tasks, filter, context);
  const railSection: RailSection = activity.value
    ? "activity"
    : filter.assignee === "me"
      ? "my"
      : "all";
  const unread = snap.notificationsUnread || snap.notificationSummaryUnread || 0;

  return (
    <div class="h-full min-h-0 w-full">
      <ProjectWorkspaceView
        project={project}
        projects={snap.projects}
        sections={sections}
        labels={labels}
        allTasks={snap.tasks}
        filteredTasks={filtered}
        filter={filter}
        sort={snap.sort}
        viewMode={viewMode.value}
        activity={activity.value}
        railSection={railSection}
        selectedTask={snap.selectedTask}
        selectedTaskId={snap.selectedTaskId}
        comments={snap.comments}
        commentsNextCursor={snap.commentsNextCursor}
        members={members}
        permissions={resolvedView.callerPermissions}
        viewer={viewer}
        today={today.value}
        loadingProject={snap.loading.project}
        loadingTasks={snap.loading.tasks}
        loadingComments={snap.loading.comments}
        error={snap.error}
        conflict={snap.conflict}
        unreadCount={unread}
        actions={actions}
      />
      {toast.value ? (
        <div class="pointer-events-none fixed right-4 bottom-4 z-[90] w-[min(92vw,360px)]">
          <Toast
            title={toast.value.tone === "danger" ? "Something went wrong" : toast.value.tone === "success" ? "Done" : "Notice"}
            description={toast.value.message}
            tone={toast.value.tone === "danger" ? "danger" : toast.value.tone === "success" ? "success" : "info"}
            dismissible
            onDismiss$={() => (toast.value = null)}
          />
        </div>
      ) : null}
    </div>
  );
});

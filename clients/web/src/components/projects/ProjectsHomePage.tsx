/* Thin container for /projects/ (Projects home + ?view=my My Tasks). */
import { $, component$, isBrowser, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { useLocation } from "@qwik.dev/router";
import { useProjectsWorkspace } from "~/data/projects/qwik";
import { useWorkspaceAdapter } from "~/data/workspace/qwik";
import { localDateIso } from "~/core/projects/selectors.ts";
import { CreateProjectDialog, type SubmitResult } from "./Dialogs";
import { MyTasksView } from "./MyTasksView";
import { ProjectsHome } from "./ProjectsHome";
import { errorCopy } from "./ui";
import type { Project } from "~/core/projects/types.ts";

export const ProjectsHomePage = component$(() => {
  const location = useLocation();
  const workspace = useProjectsWorkspace({});
  const { snapshot, controller } = workspace;
  const wsAdapter = useWorkspaceAdapter();
  const activeWorkspaceId = useSignal(wsAdapter.snapshot.value.activeWorkspaceId || "chat");
  const requestedWs = useSignal("");

  const search = location.url?.search ?? "";
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const initialMy = params.get("view") === "my";

  const myMode = useSignal(initialMy);
  const archivedFilter = useSignal<"active" | "archived">("active");
  const createOpen = useSignal(false);
  const today = useSignal(localDateIso());
  const initialized = useSignal(false);
  const myLoaded = useSignal(false);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!isBrowser) return;
    const ctrl = track(() => controller.value);
    const snap = track(() => snapshot.value);
    const wsId = track(() => wsAdapter.snapshot.value.activeWorkspaceId) || "chat";
    activeWorkspaceId.value = wsId;
    today.value = localDateIso();
    if (!ctrl || snap.loading.projects || snap.status === "idle") return;
    if (wsId && snap.workspaceId !== wsId) {
      if (requestedWs.value === wsId) return;
      requestedWs.value = wsId;
      initialized.value = false;
      void ctrl.loadProjects(wsId, archivedFilter.value === "archived");
      return;
    }
    if (initialized.value) return;
    initialized.value = true;
    void ctrl.loadNotifications({ workspaceId: wsId || snap.workspaceId, limit: 10 });
    if (myMode.value) {
      void ctrl.loadMyTasks(wsId || snap.workspaceId, "open");
      myLoaded.value = true;
    }
  });

  const loadArchived = $((archived: boolean) => {
    archivedFilter.value = archived ? "archived" : "active";
    const snap = snapshot.value;
    void controller.value?.loadProjects(activeWorkspaceId.value || snap.workspaceId, archived);
  });

  const snap = snapshot.value;
  const unread = snap.notificationsUnread || 0;

  if (myMode.value) {
    return (
      <div class="h-full min-h-0 w-full">
        <MyTasksView
          projects={snap.projects}
          myTasks={snap.myTasks}
          loading={snap.loading.projects || snap.loading.myTasks}
          error={snap.error ? errorCopy(snap.error) : null}
          today={today.value}
          unreadCount={unread}
          onOpenTask$={(projectId, taskId) => {
            if (isBrowser) {
              window.location.assign(
                `/projects/${encodeURIComponent(projectId)}/?task=${encodeURIComponent(taskId)}`,
              );
            }
          }}
          onRetry$={() => {
            void controller.value?.loadMyTasks(activeWorkspaceId.value || snap.workspaceId, "open");
          }}
          onNewProject$={() => createOpen.value = true}
        />
        {createOpen.value ? (
          <CreateProjectDialog
            existingKeys={snap.projects.map((p) => p.key)}
            onClose$={() => (createOpen.value = false)}
            onCreate$={async (input): Promise<SubmitResult> => {
              const ctrl = controller.value;
              if (!ctrl) return { ok: false, message: "Projects are still loading" };
              const result = await ctrl.createProject(input);
              if (!result.ok) {
                const reason = result.error.reason;
                return {
                  ok: false,
                  field:
                    reason === "invalid_project_key" || reason === "duplicate_project_key"
                      ? "key"
                      : reason === "invalid_project_name"
                        ? "name"
                        : reason === "invalid_description"
                          ? "description"
                          : (result.error.field as SubmitResult["field"]),
                  message: errorCopy(result.error),
                };
              }
              if (isBrowser) window.location.assign(`/projects/${encodeURIComponent(result.data.id)}/`);
              return { ok: true };
            }}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div class="h-full min-h-0 w-full">
      <ProjectsHome
        projects={snap.projects.filter((p) => (archivedFilter.value === "archived" ? true : p.status !== "archived"))}
        archivedFilter={archivedFilter.value}
        loading={snap.loading.projects}
        error={snap.error ? errorCopy(snap.error) : null}
        unreadCount={unread}
        onCreate$={() => (createOpen.value = true)}
        onToggleArchived$={(archived) => loadArchived(archived)}
        onRetry$={() => {
          void controller.value?.loadProjects(activeWorkspaceId.value || snap.workspaceId, archivedFilter.value === "archived");
        }}
        onBackToChat$={() => {
          if (isBrowser) window.location.assign("/");
        }}
      />
      {createOpen.value ? (
        <CreateProjectDialog
          existingKeys={snap.projects.map((p) => p.key)}
          onClose$={() => (createOpen.value = false)}
          onCreate$={async (input): Promise<SubmitResult> => {
            const ctrl = controller.value;
            if (!ctrl) return { ok: false, message: "Projects are still loading" };
            const result = await ctrl.createProject(input);
            if (!result.ok) {
              const reason = result.error.reason;
              return {
                ok: false,
                field:
                  reason === "invalid_project_key" || reason === "duplicate_project_key"
                    ? "key"
                    : reason === "invalid_project_name"
                      ? "name"
                      : reason === "invalid_description"
                        ? "description"
                        : (result.error.field as SubmitResult["field"]),
                message: errorCopy(result.error),
              };
            }
            if (isBrowser) window.location.assign(`/projects/${encodeURIComponent(result.data.id)}/`);
            return { ok: true };
          }}
        />
      ) : null}
    </div>
  );
});

/** Convert project list to "most recently updated first" (active before archived). */
export function sortHomeProjects(projects: readonly Project[]): Project[] {
  return [...projects]
    .filter((p) => !p.deletedAt)
    .sort((a, b) => {
      const sa = a.status === "archived" ? 1 : 0;
      const sb = b.status === "archived" ? 1 : 0;
      if (sa !== sb) return sa - sb;
      return a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    });
}

/* Project workspace view: shell + header + filter bar + view body + panel. */
import { $, component$, useOnDocument, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import type {
  CallerPermissions,
  Label,
  Project,
  ProjectError,
  ProjectMember,
  ProjectSection,
  TaskComment,
  TaskDetail,
  TaskSort,
  TaskSummary,
} from "~/core/projects/types.ts";
import type { TaskFilter } from "~/core/projects/selectors.ts";
import { buildBoardColumns, buildListGroups, hasActiveFilters } from "~/core/projects/selectors.ts";
import { CreateProjectDialog, QuickCreateDialog, SectionDialog, type SubmitResult } from "./Dialogs";
import { FilterBar, ViewSwitcher } from "./ProjectToolbar";
import { ProjectHeader } from "./ProjectHeader";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";
import { ProjectSidebar } from "./ProjectSidebar";
import { ProjectRail } from "./ProjectRail";
import { TaskBoard } from "./TaskBoard";
import { TaskDetailPanel } from "./TaskDetailPanel";
import { TaskList } from "./TaskList";
import { ProjectActivityView, TimelinePlaceholder } from "./TimelinePlaceholder";
import type { CreateTaskDraft, ProjectConflictView, ProjectWorkspaceActions } from "./types";
import { errorCopy, isUnavailableError, type ProjectViewMode, type RailSection } from "./ui";

export interface ProjectWorkspaceViewProps {
  project: Project;
  projects: Project[];
  sections: ProjectSection[];
  labels: Label[];
  allTasks: TaskSummary[];
  filteredTasks: TaskSummary[];
  filter: TaskFilter;
  sort: TaskSort;
  viewMode: ProjectViewMode;
  activity: boolean;
  railSection: RailSection;
  selectedTask: TaskDetail | null;
  selectedTaskId: string | null;
  comments: TaskComment[];
  commentsNextCursor?: string;
  members: ProjectMember[];
  permissions: CallerPermissions;
  viewer: { id: string; name: string };
  today: string;
  loadingProject?: boolean;
  loadingTasks?: boolean;
  loadingComments?: boolean;
  error: ProjectError | null;
  conflict: ProjectConflictView | null;
  offline?: boolean;
  unreadCount?: number;
  actions: ProjectWorkspaceActions;
}

type SectionDialogState =
  | { mode: "add"; afterSectionId?: string | null }
  | { mode: "rename"; sectionId: string }
  | { mode: "delete"; sectionId: string }
  | null;

export const ProjectWorkspaceView = component$<ProjectWorkspaceViewProps>((props) => {
  const { actions, permissions, project } = props;
  const archived = project.status === "archived" || props.offline === true;
  const readOnly = archived;

  const sidebarDrawer = useSignal(false);
  const quickCreate = useSignal<{ sectionId?: string } | null>(null);
  const settingsOpen = useSignal(false);
  const createProjectOpen = useSignal(false);
  const sectionDialog = useSignal<SectionDialogState>(null);

  const columns = buildBoardColumns(props.sections, props.filteredTasks);
  const groups = buildListGroups(props.sections, props.filteredTasks, props.sort);
  const activeFilters = hasActiveFilters(props.filter) || props.filter.query.trim().length > 0;

  useOnDocument(
    "keydown",
    $((event) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable === true;
      if (typing) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (quickCreate.value || settingsOpen.value || sectionDialog.value || createProjectOpen.value) return;
      if (props.selectedTask) return;
      if ((event.key === "c" || event.key === "C") && permissions.editTasks && !readOnly) {
        event.preventDefault();
        quickCreate.value = {};
      }
    }),
  );

  // On narrow screens the sidebar is a drawer; close it on Escape.
  useOnDocument(
    "keydown",
    $((event) => {
      if (event.key === "Escape" && sidebarDrawer.value) sidebarDrawer.value = false;
    }),
  );

  const sectionDialogState = sectionDialog.value;
  const sectionDialogSection =
    sectionDialogState && sectionDialogState.mode !== "add"
      ? props.sections.find((s) => s.id === sectionDialogState.sectionId)
      : undefined;
  const sectionTaskCount = sectionDialogSection
    ? props.allTasks.filter((t) => !t.deletedAt && t.sectionId === sectionDialogSection.id).length
    : 0;

  const onQuickAdd = $((sectionId: string, title: string, open: boolean) => {
    void actions.createTask$({ title, sectionId, open });
  });

  const onSelectSection = $((sectionId: string) => {
    sidebarDrawer.value = false;
    actions.setActivity$(false);
    if (props.viewMode === "timeline") actions.setView$("board");
    const el = document.querySelector<HTMLElement>(`[data-pm-section-id="${CSS.escape(sectionId)}"]`);
    el?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
  });

  const renderMain = () => {
    if (props.activity) {
      return (
        <ProjectActivityView
          tasks={props.filteredTasks}
          comments={props.comments}
          members={props.members}
          labels={props.labels}
          onOpenTask$={(taskId) => actions.openTask$(taskId)}
        />
      );
    }
    if (props.viewMode === "timeline") {
      return <TimelinePlaceholder onOpenBoard$={() => actions.setView$("board")} />;
    }
    if (props.viewMode === "list") {
      return groups.length === 0 ? (
        <div class="flex min-h-0 flex-1 items-center justify-center p-6">
          <div class="flex max-w-[380px] flex-col items-center gap-2 rounded-[var(--radius-2xl)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-1)] px-6 py-9 text-center">
            <h2 class="font-display text-[15px] font-semibold">
              {activeFilters ? "No tasks match these filters" : "No tasks yet"}
            </h2>
            <p class="text-[12.5px] text-[var(--text-secondary)]">
              {activeFilters
                ? "Try clearing a filter or searching for something else."
                : "Create the first task to start tracking work."}
            </p>
            {activeFilters ? (
              <Button size="sm" variant="secondary" onClick$={() => actions.resetFilter$()}>
                Clear filters
              </Button>
            ) : permissions.editTasks && !readOnly ? (
              <Button size="sm" onClick$={() => (quickCreate.value = {})}>
                <Icon name="plus" size={14} />
                New task
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <TaskList
          groups={groups}
          sections={props.sections}
          labels={props.labels}
          members={props.members}
          selectedTaskId={props.selectedTaskId}
          permissions={permissions}
          archived={readOnly}
          today={props.today}
          sort={props.sort}
          loading={props.loadingTasks}
          onOpenTask$={(taskId) => actions.openTask$(taskId)}
          onMoveTask$={(taskId, targetSectionId, afterTaskId) => actions.moveTask$(taskId, targetSectionId, afterTaskId ?? null)}
          onSortChange$={(sort) => actions.setSort$(sort)}
        />
      );
    }
    return (
      <TaskBoard
        columns={columns}
        sections={props.sections}
        labels={props.labels}
        members={props.members}
        selectedTaskId={props.selectedTaskId}
        permissions={permissions}
        archived={readOnly}
        today={props.today}
        loading={props.loadingTasks}
        onOpenTask$={(taskId) => actions.openTask$(taskId)}
        onQuickAdd$={onQuickAdd}
        onMoveTask$={(taskId, targetSectionId, afterTaskId) => actions.moveTask$(taskId, targetSectionId, afterTaskId ?? null)}
        onSectionMenu$={(action, sectionId) => {
          if (action === "rename") sectionDialog.value = { mode: "rename", sectionId };
          else if (action === "delete") sectionDialog.value = { mode: "delete", sectionId };
          else if (action === "add-after") sectionDialog.value = { mode: "add", afterSectionId: sectionId };
          else if (action === "move-left" || action === "move-right") {
            const ordered = [...props.sections];
            const index = ordered.findIndex((s) => s.id === sectionId);
            const swap = action === "move-left" ? index - 1 : index + 1;
            if (index < 0 || swap < 0 || swap >= ordered.length) return;
            const target = ordered[swap];
            const after = action === "move-left" ? ordered[index - 2]?.id ?? null : target.id;
            actions.moveSection$(sectionId, after);
          }
        }}
        onAddSection$={() => (sectionDialog.value = { mode: "add", afterSectionId: null })}
      />
    );
  };

  return (
    <div class="flex h-full min-h-0 w-full overflow-hidden bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      <ProjectRail unreadCount={props.unreadCount} active={true} />

      <ProjectSidebar
        project={project}
        projects={props.projects}
        sections={props.sections}
        labels={props.labels}
        tasks={props.allTasks}
        permissions={permissions}
        activeSection={props.railSection}
        viewerId={props.viewer.id}
        unreadCount={props.unreadCount ?? 0}
        onSwitchProject$={(projectId, action) => {
          if (action === "new") createProjectOpen.value = true;
          else if (action === "projects") actions.navigate$("/projects/");
          else if (projectId) actions.navigate$(`/projects/${encodeURIComponent(projectId)}/`);
        }}
        onSelectView$={(view) => {
          if (view === "activity") {
            actions.setActivity$(true);
            actions.openTask$(null);
          } else if (view === "my") {
            actions.setActivity$(false);
            actions.setFilter$({ assignee: "me" });
          } else {
            actions.setActivity$(false);
            actions.setFilter$({ assignee: "any" });
          }
        }}
        onSelectSection$={onSelectSection}
        onSelectLabel$={(labelId) => {
          actions.setActivity$(false);
          actions.setFilter$({ labelIds: [labelId] });
        }}
        onAddSection$={() => (sectionDialog.value = { mode: "add", afterSectionId: null })}
        onOpenSettings$={() => (settingsOpen.value = true)}
      />

      <div class="flex min-h-0 min-w-0 flex-1">
        <main class="flex min-h-0 min-w-0 flex-1 flex-col" aria-busy={props.loadingTasks ? "true" : undefined}>
          <ProjectHeader
            project={project}
            permissions={permissions}
            members={props.members}
            searchValue={props.filter.query}
            unreadCount={props.unreadCount}
            onSearchChange$={(query) => {
              actions.setActivity$(false);
              actions.setFilter$({ query });
            }}
            onNewTask$={() => (quickCreate.value = {})}
            onOpenSettings$={() => (settingsOpen.value = true)}
            onOpenSidebar$={() => (sidebarDrawer.value = true)}
            onBackToProjects$={() => actions.navigate$("/projects/")}
          />

          {archived ? (
            <div class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2 text-[12px] text-[var(--text-secondary)] sm:px-4">
              <Icon name="archive" size={14} class="text-[var(--text-tertiary)]" />
              <span>
                {props.offline
                  ? "Offline — showing saved tasks. Edits will sync."
                  : "This project is archived — read-only."}
              </span>
              <span class="ml-auto flex items-center gap-2">
                {!props.offline && permissions.manageProject ? (
                  <button
                    type="button"
                    onClick$={() => actions.archiveProject$(project.id, false)}
                    class="inline-flex h-7 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    Unarchive
                  </button>
                ) : null}
                <a
                  href="/projects/"
                  preventdefault:click
                  onClick$={() => actions.navigate$("/projects/")}
                  class="inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  Back to Projects
                </a>
              </span>
            </div>
          ) : null}

          {props.conflict ? (
            <div
              role="status"
              class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--warning-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] sm:px-4"
            >
              <Icon name="alert-circle" size={14} class="shrink-0 text-[var(--warning)]" />
              <span class="min-w-0 flex-1">{props.conflict.message || "Task changed since you opened it."}</span>
              <button
                type="button"
                onClick$={() => {
                  actions.dismissConflict$();
                  actions.refresh$();
                }}
                class="inline-flex h-7 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                Show latest
              </button>
              <button
                type="button"
                onClick$={() => actions.dismissConflict$()}
                class="inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {props.error && !isUnavailableError(props.error) ? (
            <div
              role="alert"
              class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] sm:px-4"
            >
              <Icon name="alert-circle" size={14} class="shrink-0 text-[var(--danger)]" />
              <span class="min-w-0 flex-1">{errorCopy(props.error)}</span>
              {props.error.retryable !== false ? (
                <button
                  type="button"
                  onClick$={() => actions.refresh$()}
                  class="inline-flex h-7 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  Retry
                </button>
              ) : null}
              <button
                type="button"
                onClick$={() => actions.dismissError$()}
                class="inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          <div class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 pt-2.5 pb-2 sm:px-4">
            <ViewSwitcher
              view={props.viewMode}
              activity={props.activity}
              onChange$={(view) => {
                actions.setActivity$(false);
                actions.setView$(view);
              }}
              onActivity$={(activity) => {
                actions.setActivity$(activity);
                if (activity) actions.openTask$(null);
              }}
            />
            {props.loadingTasks ? (
              <span role="status" class="ml-auto inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
                <Icon name="clock" size={12} />
                Loading tasks…
              </span>
            ) : null}
          </div>

          {!props.activity && props.viewMode !== "timeline" ? (
            <FilterBar
              filter={props.filter}
              sort={props.sort}
              labels={props.labels}
              members={props.members}
              viewer={props.viewer}
              resultCount={props.filteredTasks.filter((t) => !t.deletedAt).length}
              onFilter$={(patch) => actions.setFilter$(patch)}
              onReset$={() => actions.resetFilter$()}
              onSort$={(sort) => actions.setSort$(sort)}
            />
          ) : null}

          {props.loadingProject && props.allTasks.length === 0 ? (
            <div aria-busy="true" aria-label="Loading project" class="flex min-h-0 flex-1 gap-3 p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} class="flex w-[288px] shrink-0 flex-col gap-2">
                  <div class="pm-skeleton h-7 w-32 rounded-[var(--radius-sm)]" />
                  {[0, 1, 2].map((j) => (
                    <div key={j} class="pm-skeleton h-[76px] rounded-[var(--radius-md)]" />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            renderMain()
          )}
        </main>

        {props.selectedTask ? (
          <div class="fixed inset-0 z-50 flex justify-end bg-[var(--overlay)] lg:static lg:z-auto lg:bg-transparent">
            <TaskDetailPanel
              task={props.selectedTask}
              project={project}
              sections={props.sections}
              labels={props.labels}
              members={props.members}
              comments={props.comments}
              commentsNextCursor={props.commentsNextCursor}
              permissions={permissions}
              archived={readOnly}
              viewerId={props.viewer.id}
              viewerName={props.viewer.name}
              today={props.today}
              loadingComments={props.loadingComments}
              onClose$={() => actions.openTask$(null)}
              onUpdateTask$={(taskId, patch, baseVersion) => actions.updateTask$(taskId, patch, baseVersion)}
              onMoveTask$={(taskId, targetSectionId, afterTaskId) => actions.moveTask$(taskId, targetSectionId, afterTaskId ?? null)}
              onDeleteTask$={(taskId) => actions.deleteTask$(taskId)}
              onToggleWatch$={(taskId, watching) => actions.toggleWatch$(taskId, watching)}
              onAddChecklist$={(taskId, text) => actions.addChecklist$(taskId, text)}
              onUpdateChecklist$={(itemId, patch, baseVersion) => actions.updateChecklist$(itemId, patch, baseVersion)}
              onDeleteChecklist$={(itemId) => actions.deleteChecklist$(itemId)}
              onCreateComment$={(taskId, body) => actions.createComment$(taskId, body)}
              onUpdateComment$={(commentId, body, baseVersion) => actions.updateComment$(commentId, body, baseVersion)}
              onDeleteComment$={(commentId, baseVersion) => actions.deleteComment$(commentId, baseVersion)}
              onLoadMoreComments$={() => actions.loadMoreComments$()}
              onAddLink$={(taskId, input) => actions.addLink$(taskId, input)}
              onRemoveLink$={(linkId) => actions.removeLink$(linkId)}
              onUnbindAttachment$={(taskId, attachmentId) => actions.unbindAttachment$(taskId, attachmentId)}
              onUploadAttachment$={actions.uploadAttachment$ ? (taskId) => actions.uploadAttachment$?.(taskId) : undefined}
              onCreateLabel$={(name, tone) => {
                void actions.createLabel$(name, tone);
              }}
              onOpenLink$={(link) => {
                if (link.url) {
                  window.open(link.url, "_blank", "noopener,noreferrer");
                } else {
                  actions.toast$("Open this linked item from Chat or Docs.", "info");
                }
              }}
            />
          </div>
        ) : null}
      </div>

      {/* Mobile project sidebar drawer */}
      {sidebarDrawer.value ? (
        <div class="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close project navigation"
            onClick$={() => (sidebarDrawer.value = false)}
            class="ui-overlay absolute inset-0 block h-full w-full bg-[var(--overlay)] focus-visible:outline-none"
          />
          <div role="dialog" aria-modal="true" aria-label="Project navigation" class="ui-drawer relative z-10 flex h-full">
            <ProjectSidebar
              drawer
              project={project}
              projects={props.projects}
              sections={props.sections}
              labels={props.labels}
              tasks={props.allTasks}
              permissions={permissions}
              activeSection={props.railSection}
              viewerId={props.viewer.id}
              unreadCount={props.unreadCount ?? 0}
              onClose$={() => (sidebarDrawer.value = false)}
              onSwitchProject$={(projectId, action) => {
                sidebarDrawer.value = false;
                if (action === "new") createProjectOpen.value = true;
                else if (action === "projects") actions.navigate$("/projects/");
                else if (projectId) actions.navigate$(`/projects/${encodeURIComponent(projectId)}/`);
              }}
              onSelectView$={(view) => {
                sidebarDrawer.value = false;
                if (view === "activity") {
                  actions.setActivity$(true);
                  actions.openTask$(null);
                } else if (view === "my") {
                  actions.setActivity$(false);
                  actions.setFilter$({ assignee: "me" });
                } else {
                  actions.setActivity$(false);
                  actions.setFilter$({ assignee: "any" });
                }
              }}
              onSelectSection$={onSelectSection}
              onSelectLabel$={(labelId) => {
                sidebarDrawer.value = false;
                actions.setActivity$(false);
                actions.setFilter$({ labelIds: [labelId] });
              }}
              onAddSection$={() => {
                sidebarDrawer.value = false;
                sectionDialog.value = { mode: "add", afterSectionId: null };
              }}
              onOpenSettings$={() => {
                sidebarDrawer.value = false;
                settingsOpen.value = true;
              }}
            />
          </div>
        </div>
      ) : null}

      {quickCreate.value ? (
        <QuickCreateDialog
          sections={props.sections}
          members={props.members}
          labels={props.labels}
          initialSectionId={quickCreate.value.sectionId}
          offline={props.offline}
          viewerId={props.viewer.id}
          onClose$={() => (quickCreate.value = null)}
          onSubmit$={async (draft: CreateTaskDraft): Promise<SubmitResult> => {
            const result = await actions.createTask$(draft);
            return {
              ok: result.ok,
              field: result.field === "title" || result.field === "description" ? result.field : undefined,
              message: result.message,
            };
          }}
        />
      ) : null}

      {settingsOpen.value ? (
        <ProjectSettingsDialog
          project={project}
          permissions={permissions}
          members={props.members}
          viewerId={props.viewer.id}
          offline={props.offline}
          onClose$={() => (settingsOpen.value = false)}
          onSaveGeneral$={(patch, baseVersion) => actions.updateProject$(patch, baseVersion)}
          onArchive$={(archive) => actions.archiveProject$(project.id, archive)}
          onDelete$={(confirmKey) => actions.deleteProject$(project.id, confirmKey)}
          onSetMember$={(userId, role) => actions.setMember$(userId, role)}
          onRemoveMember$={(userId) => actions.removeMember$(userId)}
          onBackToProjects$={() => actions.navigate$("/projects/")}
        />
      ) : null}

      {createProjectOpen.value ? (
        <CreateProjectDialog
          existingKeys={props.projects.map((p) => p.key)}
          offline={props.offline}
          onClose$={() => (createProjectOpen.value = false)}
          onCreate$={async (input) => {
            const result = await actions.createProject$(input);
            return { ok: result.ok, field: result.field as SubmitResult["field"], message: result.message };
          }}
        />
      ) : null}

      {sectionDialogState ? (
        <SectionDialog
          mode={sectionDialogState.mode}
          section={sectionDialogSection}
          sections={props.sections}
          sectionTaskCount={sectionTaskCount}
          afterSectionId={sectionDialogState.mode === "add" ? sectionDialogState.afterSectionId : undefined}
          onClose$={() => (sectionDialog.value = null)}
          onAdd$={(name, kind) =>
            actions.createSection$(
              name,
              kind,
              sectionDialogState.mode === "add" ? sectionDialogState.afterSectionId : null,
            )
          }
          onRename$={(name) =>
            sectionDialogSection
              ? actions.updateSection$(sectionDialogSection.id, { name }, sectionDialogSection.version)
              : Promise.resolve({ ok: false, message: "Section not found" })
          }
          onDelete$={(targetSectionId) =>
            sectionDialogSection
              ? actions.deleteSection$(sectionDialogSection.id, targetSectionId)
              : Promise.resolve({ ok: false, message: "Section not found" })
          }
        />
      ) : null}
    </div>
  );
});

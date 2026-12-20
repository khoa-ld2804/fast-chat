/* Projects-mode sidebar: project switcher, views, sections, labels, settings. */
import {
  $,
  component$,
  useOnDocument,
  useSignal,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import type {
  CallerPermissions,
  Label,
  Project,
  ProjectSection,
  TaskSummary,
} from "~/core/projects/types.ts";
import type { RailSection } from "./ui";
import { SectionDot } from "./badges";

export interface ProjectSidebarProps {
  project: Project;
  projects: Project[];
  sections: ProjectSection[];
  labels: Label[];
  tasks: TaskSummary[];
  permissions: CallerPermissions;
  activeSection: RailSection;
  viewerId: string;
  unreadCount: number;
  drawer?: boolean;
  onClose$?: QRL<() => void>;
  onSwitchProject$: QRL<(projectId: string, action?: "open" | "new" | "projects") => void>;
  onSelectView$: QRL<(view: RailSection) => void>;
  onSelectSection$: QRL<(sectionId: string) => void>;
  onSelectLabel$: QRL<(labelId: string) => void>;
  onAddSection$: QRL<() => void>;
  onOpenSettings$: QRL<() => void>;
}

export const ProjectSidebar = component$<ProjectSidebarProps>((props) => {
  const switcherOpen = useSignal(false);
  const switcherRef = useSignal<HTMLDivElement>();
  const labelsExpanded = useSignal(false);

  useOnDocument(
    "click",
    $((event) => {
      if (switcherOpen.value && !switcherRef.value?.contains(event.target as Node)) {
        switcherOpen.value = false;
      }
    }),
  );

  const isDone = (task: TaskSummary, sectionId: string) => {
    const section = props.sections.find((s) => s.id === sectionId);
    return section?.kind === "done" || Boolean(task.completedAt);
  };
  const openCountFor = (sectionId: string) =>
    props.tasks.filter((t) => !t.deletedAt && t.sectionId === sectionId && !isDone(t, sectionId)).length;
  const totalOpen = props.tasks.filter(
    (t) => !t.deletedAt && !isDone(t, t.sectionId),
  ).length;
  const myOpen = props.tasks.filter(
    (t) => !t.deletedAt && t.assigneeId === props.viewerId && !isDone(t, t.sectionId),
  ).length;
  const shownLabels = labelsExpanded.value ? props.labels : props.labels.slice(0, 6);

  return (
    <aside
      aria-label="Project navigation"
      class={cx(
        "flex h-full w-[var(--sidebar-w)] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-1)]",
        props.drawer ? "w-[min(84vw,300px)]" : "hidden lg:flex",
      )}
    >
      {/* Project switcher */}
      <div ref={switcherRef} class="relative shrink-0 border-b border-[var(--border-subtle)] px-2.5 py-2">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={switcherOpen.value}
          aria-label={`Switch project — current ${props.project.key} ${props.project.name}`}
          onClick$={() => (switcherOpen.value = !switcherOpen.value)}
          class="flex min-h-9 w-full items-center gap-2 rounded-[var(--radius-sm)] px-1.5 py-1 text-left hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <span class="grid size-7 shrink-0 place-items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] font-mono text-[10.5px] font-semibold text-[var(--text-primary)]">
            {props.project.key}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block font-mono text-[9.5px] leading-tight tracking-[0.06em] text-[var(--text-tertiary)] uppercase">
              Project
            </span>
            <span class="block truncate text-[12.5px] leading-tight font-semibold text-[var(--text-primary)]">
              {props.project.name}
            </span>
          </span>
          <Icon name="chevron-down" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
        </button>
        {switcherOpen.value ? (
          <div
            role="menu"
            aria-label="Project switcher"
            class="ui-pop-in absolute top-[calc(100%+2px)] right-2.5 left-2.5 z-50 max-h-[360px] overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1.5 shadow-[var(--shadow-2)]"
          >
            <p class="px-2 pt-1 pb-1 font-mono text-[9.5px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
              Projects
            </p>
            {props.projects
              .filter((p) => p.status !== "archived" && !p.deletedAt)
              .map((project) => (
                <button
                  key={project.id}
                  type="button"
                  role="menuitem"
                  onClick$={() => {
                    switcherOpen.value = false;
                    if (project.id === props.project.id) return;
                    props.onSwitchProject$(project.id, "open");
                  }}
                  class={cx(
                    "flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    project.id === props.project.id
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]",
                  )}
                >
                  <span class="w-8 shrink-0 font-mono text-[10px] font-semibold text-[var(--text-tertiary)]">
                    {project.key}
                  </span>
                  <span class="min-w-0 flex-1 truncate">{project.name}</span>
                  {project.visibility === "private" ? (
                    <Icon name="lock" size={11} class="shrink-0 text-[var(--text-tertiary)]" />
                  ) : null}
                  {project.id === props.project.id ? (
                    <Icon name="check" size={12} class="shrink-0 text-[var(--accent-text)]" />
                  ) : null}
                </button>
              ))}
            <div class="my-1 border-t border-[var(--border-subtle)]" />
            <button
              type="button"
              role="menuitem"
              onClick$={() => {
                switcherOpen.value = false;
                props.onSwitchProject$("", "new");
              }}
              class="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="plus" size={13} />
              New project
            </button>
            <button
              type="button"
              role="menuitem"
              onClick$={() => {
                switcherOpen.value = false;
                props.onSwitchProject$("", "projects");
              }}
              class="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="folder" size={13} />
              All projects
            </button>
          </div>
        ) : null}
      </div>

      <nav aria-label="Project views" class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <ul class="flex flex-col gap-0.5">
          <li>
            <button
              type="button"
              aria-current={props.activeSection === "all" ? "page" : undefined}
              onClick$={() => {
                props.onSelectView$("all");
                props.onClose$?.();
              }}
              class={cx(
                "flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                props.activeSection === "all"
                  ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
              )}
            >
              <Icon name="check-square" size={14} class="text-[var(--text-tertiary)]" />
              <span class="flex-1">All tasks</span>
              <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">{totalOpen}</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              aria-current={props.activeSection === "my" ? "page" : undefined}
              onClick$={() => {
                props.onSelectView$("my");
                props.onClose$?.();
              }}
              class={cx(
                "flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                props.activeSection === "my"
                  ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
              )}
            >
              <Icon name="users" size={14} class="text-[var(--text-tertiary)]" />
              <span class="flex-1">My Tasks</span>
              {props.unreadCount > 0 ? (
                <span
                  aria-label={`${props.unreadCount} unread notifications`}
                  class="size-1.5 rounded-full bg-[var(--accent)]"
                />
              ) : null}
              <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">{myOpen}</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              aria-current={props.activeSection === "activity" ? "page" : undefined}
              onClick$={() => {
                props.onSelectView$("activity");
                props.onClose$?.();
              }}
              class={cx(
                "flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                props.activeSection === "activity"
                  ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
              )}
            >
              <Icon name="activity" size={14} class="text-[var(--text-tertiary)]" />
              Activity
            </button>
          </li>
        </ul>

        <section class="mt-4" aria-label="Sections">
          <div class="flex items-center justify-between px-2 pb-1">
            <h2 class="font-mono text-[9.5px] tracking-[0.1em] text-[var(--text-tertiary)] uppercase">
              Sections
            </h2>
            {props.permissions.manageSections && props.project.status !== "archived" ? (
              <button
                type="button"
                aria-label="Add section"
                onClick$={() => props.onAddSection$()}
                class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="plus" size={12} />
              </button>
            ) : null}
          </div>
          <ul class="flex flex-col gap-0.5">
            {props.sections.map((section) => (
              <li key={section.id}>
                <button
                  type="button"
                  onClick$={() => {
                    props.onSelectSection$(section.id);
                    props.onClose$?.();
                  }}
                  class="flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  <SectionDot kind={section.kind} />
                  <span class="min-w-0 flex-1 truncate">{section.name}</span>
                  <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                    {openCountFor(section.id)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section class="mt-4" aria-label="Labels">
          <h2 class="px-2 pb-1 font-mono text-[9.5px] tracking-[0.1em] text-[var(--text-tertiary)] uppercase">
            Labels
          </h2>
          {props.labels.length === 0 ? (
            <p class="px-2 py-1 text-[11.5px] text-[var(--text-tertiary)]">No labels yet</p>
          ) : (
            <ul class="flex flex-col gap-0.5">
              {shownLabels.map((label) => (
                <li key={label.id}>
                  <button
                    type="button"
                    onClick$={() => {
                      props.onSelectLabel$(label.id);
                      props.onClose$?.();
                    }}
                    class="flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    <span
                      aria-hidden="true"
                      class={cx(
                        "size-1.5 shrink-0 rounded-full",
                        label.tone === "accent"
                          ? "bg-[var(--accent)]"
                          : label.tone === "success"
                            ? "bg-[var(--success)]"
                            : label.tone === "warning"
                              ? "bg-[var(--warning)]"
                              : label.tone === "danger"
                                ? "bg-[var(--danger)]"
                                : "bg-[var(--text-tertiary)]",
                      )}
                    />
                    <span class="min-w-0 flex-1 truncate">{label.name}</span>
                  </button>
                </li>
              ))}
              {props.labels.length > 6 ? (
                <li>
                  <button
                    type="button"
                    onClick$={() => (labelsExpanded.value = !labelsExpanded.value)}
                    class="flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    {labelsExpanded.value ? "Show less" : `More (${props.labels.length - 6})`}
                  </button>
                </li>
              ) : null}
            </ul>
          )}
        </section>
      </nav>

      <div class="shrink-0 border-t border-[var(--border-subtle)] p-2">
        <button
          type="button"
          onClick$={() => props.onOpenSettings$()}
          class="flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="settings" size={14} class="text-[var(--text-tertiary)]" />
          Project settings
        </button>
      </div>
    </aside>
  );
});

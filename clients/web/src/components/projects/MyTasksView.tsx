/* Cross-project My Tasks view (/projects/?view=my). */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import type { Project, TaskSummary } from "~/core/projects/types.ts";
import { dueState } from "~/core/projects/selectors.ts";
import { ProjectRail } from "./ProjectRail";
import { DateBadge, KeyBadge, PriorityBadge } from "./badges";
import { dueLabel as formatDueLabel, taskKey } from "./ui";

export interface MyTasksViewProps {
  projects: Project[];
  myTasks: TaskSummary[];
  loading?: boolean;
  error?: string | null;
  today: string;
  unreadCount?: number;
  onOpenTask$: QRL<(projectId: string, taskId: string) => void>;
  onRetry$?: QRL<() => void>;
  onNewProject$?: QRL<() => void>;
}

export const MyTasksView = component$<MyTasksViewProps>((props) => {
  const projectById = new Map(props.projects.map((p) => [p.id, p]));
  const sorted = [...props.myTasks]
    .filter((t) => !t.deletedAt)
    .sort((a, b) => {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return a.updatedAt < b.updatedAt ? 1 : -1;
    });

  return (
    <div class="flex h-full min-h-0 w-full bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)]">
      <ProjectRail unreadCount={props.unreadCount} active={true} />
      <div class="flex min-w-0 flex-1 flex-col">
        <header class="flex h-[var(--header-h)] shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-4 sm:px-6">
          <Icon name="users" size={16} class="text-[var(--text-tertiary)]" />
          <h1 class="font-display text-[15px] font-semibold tracking-[-0.01em]">My Tasks</h1>
          <a
            href="/projects/"
            class="ml-auto inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name="folder" size={13} />
            All projects
          </a>
        </header>
        <main class="min-h-0 flex-1 overflow-y-auto">
          <div class="mx-auto flex w-full max-w-[860px] flex-col gap-3 px-4 py-5 sm:px-6 sm:py-7">
            {props.error ? (
              <div role="alert" class="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-4 py-3 text-[13px]">
                <Icon name="alert-circle" size={15} class="text-[var(--danger)]" />
                <span class="min-w-0 flex-1 text-[var(--text-secondary)]">{props.error}</span>
                {props.onRetry$ ? (
                  <Button size="sm" variant="secondary" onClick$={() => props.onRetry$?.()}>
                    Retry
                  </Button>
                ) : null}
              </div>
            ) : null}
            {props.loading && sorted.length === 0 ? (
              <div aria-busy="true" aria-label="Loading your tasks" class="flex flex-col gap-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} class="pm-skeleton h-[52px] rounded-[var(--radius-md)]" />
                ))}
              </div>
            ) : sorted.length === 0 ? (
              <div class="flex flex-col items-center gap-3 rounded-[var(--radius-2xl)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-1)] px-6 py-12 text-center">
                <span class="grid size-11 place-items-center rounded-[var(--radius-md)] bg-[var(--surface-2)] text-[var(--text-tertiary)]">
                  <Icon name="check-square" size={20} />
                </span>
                <h2 class="font-display text-[15px] font-semibold">Nothing assigned to you</h2>
                <p class="max-w-[360px] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                  Tasks assigned to you across your projects show up here.
                </p>
                {props.onNewProject$ ? (
                  <Button size="sm" onClick$={() => props.onNewProject$?.()}>
                    <Icon name="plus" size={14} />
                    New project
                  </Button>
                ) : null}
              </div>
            ) : (
              <ul class="flex flex-col gap-1.5">
                {sorted.map((task) => {
                  const project = projectById.get(task.projectId);
                  const done = Boolean(task.completedAt);
                  const due = task.dueDate ? dueState(task.dueDate, props.today) : "none";
                  return (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick$={() => props.onOpenTask$(task.projectId, task.id)}
                        class="flex min-h-[52px] w-full flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                      >
                        {project ? <KeyBadge keyValue={project.key} /> : null}
                        <span class="min-w-0 flex-1">
                          <span class="block truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {task.title}
                          </span>
                          <span class="mt-0.5 block font-mono text-[10.5px] text-[var(--text-tertiary)]">
                            {taskKey(task, project?.key)}
                            {project ? ` · ${project.name}` : ""}
                            {task.dueDate ? ` · Due ${formatDueLabel(task.dueDate, props.today)}` : ""}
                          </span>
                        </span>
                        {task.priority && task.priority !== "none" ? (
                          <PriorityBadge priority={task.priority} />
                        ) : null}
                        {task.dueDate && !done ? (
                          <DateBadge dueDate={task.dueDate} state={due} today={props.today} />
                        ) : null}
                        <Icon name="chevron-right" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </main>
      </div>
    </div>
  );
});

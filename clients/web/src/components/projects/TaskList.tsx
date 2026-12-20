/* Task list: grouped collapsible sections on desktop table-like rows,
 * stacked two-line rows on mobile. */
import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import type {
  CallerPermissions,
  Label,
  ProjectMember,
  ProjectSection,
  TaskSort,
} from "~/core/projects/types.ts";
import type { ListGroup } from "~/core/projects/selectors.ts";
import { dueState } from "~/core/projects/selectors.ts";
import { Avatar } from "~/components/ui/Avatar";
import { PriorityBadge, DateBadge, LabelChip, SectionDot } from "./badges";
import { taskKey } from "./ui";

export interface TaskListProps {
  groups: ListGroup[];
  sections: ProjectSection[];
  labels: Label[];
  members: ProjectMember[];
  selectedTaskId: string | null;
  permissions: CallerPermissions;
  archived?: boolean;
  today: string;
  sort: TaskSort;
  loading?: boolean;
  onOpenTask$: QRL<(taskId: string) => void>;
  onMoveTask$: QRL<(taskId: string, targetSectionId: string, afterTaskId?: string | null) => void>;
  onSortChange$?: QRL<(sort: TaskSort) => void>;
}

const COLUMNS: { id: TaskSort; label: string; class: string }[] = [
  { id: "board", label: "Task", class: "flex-1" },
  { id: "board", label: "Section", class: "hidden w-[130px] shrink-0 lg:block" },
  { id: "board", label: "Assignee", class: "hidden w-[120px] shrink-0 md:block" },
  { id: "priority", label: "Priority", class: "hidden w-[96px] shrink-0 sm:block" },
  { id: "due", label: "Due date", class: "hidden w-[100px] shrink-0 md:block" },
  { id: "board", label: "Labels", class: "hidden w-[160px] shrink-0 xl:block" },
];

export const TaskList = component$<TaskListProps>((props) => {
  const collapsed = useSignal<string[]>([]);
  const moveMenuTask = useSignal<string | null>(null);

  const toggleGroup = $((key: string) => {
    collapsed.value = collapsed.value.includes(key)
      ? collapsed.value.filter((k) => k !== key)
      : [...collapsed.value, key];
  });

  if (props.loading && props.groups.length === 0) {
    return (
      <div aria-busy="true" aria-label="Loading tasks" class="flex flex-col gap-2 p-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} class="pm-skeleton h-10 rounded-[var(--radius-sm)]" />
        ))}
      </div>
    );
  }

  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-3 py-2 sm:px-4" role="table" aria-label="Tasks">
      <div
        role="row"
        class="hidden h-8 items-center gap-2 border-b border-[var(--border-subtle)] px-2 font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase md:flex"
      >
        {COLUMNS.map((col, index) => (
          <div key={`${col.label}-${index}`} role="columnheader" class={col.class}>
            {props.onSortChange$ && col.id !== "board" ? (
              <button
                type="button"
                onClick$={() => props.onSortChange$?.(col.id)}
                class={cx(
                  "inline-flex items-center gap-1 rounded-[var(--radius-sm)] uppercase hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                  props.sort === col.id && "text-[var(--accent-text)]",
                )}
              >
                {col.label}
                {props.sort === col.id ? <Icon name="arrow-down" size={10} /> : null}
              </button>
            ) : (
              col.label
            )}
          </div>
        ))}
        <div class="w-6 shrink-0" />
      </div>

      {props.groups.map((group) => {
        const isCollapsed = collapsed.value.includes(group.key);
        const section = props.sections.find((s) => s.id === group.sectionId);
        return (
          <section key={group.key} aria-label={`${group.label} group`} class="mt-2">
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick$={() => toggleGroup(group.key)}
              class="flex h-8 w-full items-center gap-1.5 rounded-[var(--radius-sm)] px-2 text-left hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon
                name={isCollapsed ? "chevron-right" : "chevron-down"}
                size={12}
                class="text-[var(--text-tertiary)]"
              />
              <SectionDot kind={group.kind} />
              <h2 class="text-[12.5px] font-semibold text-[var(--text-primary)]">{group.label}</h2>
              <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">{group.tasks.length}</span>
            </button>
            {!isCollapsed ? (
              <ul class="mt-0.5 flex flex-col">
                {group.tasks.map((task) => {
                  const done = section?.kind === "done" || Boolean(task.completedAt);
                  const assignee = task.assigneeId
                    ? props.members.find((m) => m.userId === task.assigneeId)
                    : undefined;
                  const rawLabels =
                    task.labels && task.labels.length > 0
                      ? task.labels
                      :
                    (task.labelIds ?? [])
                      .map((id) => props.labels.find((l) => l.id === id))
                      .filter((l): l is Label => Boolean(l));
                  const seenLabelIds = new Set<string>();
                  const taskLabels = rawLabels.filter((label) => {
                    if (seenLabelIds.has(label.id)) return false;
                    seenLabelIds.add(label.id);
                    return true;
                  });
                  const due = task.dueDate ? dueState(task.dueDate, props.today) : "none";
                  const selected = props.selectedTaskId === task.id;
                  const menuOpen = moveMenuTask.value === task.id;
                  return (
                    <li
                      key={task.id}
                      role="row"
                      class={cx(
                        "group flex flex-col gap-1 rounded-[var(--radius-sm)] border border-transparent px-2 py-2 transition-colors hover:border-[var(--border-subtle)] hover:bg-[var(--surface-2)] md:min-h-[40px] md:flex-row md:items-center md:gap-2 md:py-1.5",
                        selected && "border-[var(--accent-border)] bg-[var(--surface-2)]",
                      )}
                    >
                      <div class="flex min-w-0 flex-1 items-center gap-2">
                        <button
                          type="button"
                          onClick$={() => props.onOpenTask$(task.id)}
                          class={cx(
                            "min-w-0 flex-1 truncate text-left text-[13px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] focus-visible:outline-none",
                            done && "text-[var(--text-secondary)] line-through",
                          )}
                        >
                          {task.title}
                        </button>
                        <span class="hidden shrink-0 font-mono text-[10.5px] text-[var(--text-tertiary)] sm:inline">
                          {taskKey(task)}
                        </span>
                      </div>
                      <div
                        role="cell"
                        class="hidden w-[130px] shrink-0 items-center gap-1.5 text-[12px] text-[var(--text-secondary)] lg:flex"
                      >
                        {section ? (
                          <>
                            <SectionDot kind={section.kind} />
                            <span class="truncate">{section.name}</span>
                          </>
                        ) : null}
                      </div>
                      <div role="cell" class="hidden w-[120px] shrink-0 items-center gap-1.5 text-[12px] text-[var(--text-secondary)] md:flex">
                        {assignee ? (
                          <>
                            <Avatar name={assignee.displayName || assignee.handle || assignee.userId} size="xs" tone="neutral" />
                            <span class="truncate">{assignee.displayName || assignee.handle || assignee.userId}</span>
                          </>
                        ) : task.assigneeId ? (
                          <span class="truncate">{task.assigneeId}</span>
                        ) : (
                          <span class="text-[var(--text-tertiary)]">Unassigned</span>
                        )}
                      </div>
                      <div role="cell" class="hidden w-[96px] shrink-0 sm:block">
                        {task.priority && task.priority !== "none" ? (
                          <PriorityBadge priority={task.priority} />
                        ) : (
                          <span class="text-[11.5px] text-[var(--text-tertiary)]">—</span>
                        )}
                      </div>
                      <div role="cell" class="hidden w-[100px] shrink-0 md:block">
                        {task.dueDate ? (
                          <DateBadge dueDate={task.dueDate} state={due} done={done} today={props.today} />
                        ) : (
                          <span class="text-[11.5px] text-[var(--text-tertiary)]">—</span>
                        )}
                      </div>
                      <div role="cell" class="hidden w-[160px] shrink-0 flex-wrap gap-1 xl:flex">
                        {taskLabels.slice(0, 2).map((label) => (
                          <LabelChip key={label.id} label={label} />
                        ))}
                        {taskLabels.length > 2 ? (
                          <span class="font-mono text-[10px] text-[var(--text-tertiary)]">+{taskLabels.length - 2}</span>
                        ) : null}
                      </div>
                      <div class="flex items-center gap-1.5 md:hidden">
                        <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                          {section?.name ?? group.label} · {taskKey(task)}
                        </span>
                        {task.dueDate ? <DateBadge dueDate={task.dueDate} state={due} done={done} today={props.today} /> : null}
                        {task.priority && task.priority !== "none" ? <PriorityBadge priority={task.priority} /> : null}
                      </div>
                      {props.permissions.editTasks && !props.archived ? (
                        <div class="relative ml-auto shrink-0">
                          <button
                            type="button"
                            aria-label={`${taskKey(task)} task menu`}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            onClick$={() => (moveMenuTask.value = menuOpen ? null : task.id)}
                            class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                          >
                            <Icon name="more-horizontal" size={13} />
                          </button>
                          {menuOpen ? (
                            <div
                              role="menu"
                              aria-label={`${taskKey(task)} move menu`}
                              class="ui-pop-in absolute top-[calc(100%+4px)] right-0 z-50 min-w-[170px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-1)]"
                            >
                              <p class="px-2 pt-1 pb-0.5 font-mono text-[9.5px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
                                Move to
                              </p>
                              {props.sections.map((target) => (
                                <button
                                  key={target.id}
                                  type="button"
                                  role="menuitem"
                                  disabled={target.id === task.sectionId}
                                  onClick$={() => {
                                    moveMenuTask.value = null;
                                    props.onMoveTask$(task.id, target.id, null);
                                  }}
                                  class="flex w-full items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] disabled:opacity-40"
                                >
                                  <SectionDot kind={target.kind} />
                                  {target.name}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
});

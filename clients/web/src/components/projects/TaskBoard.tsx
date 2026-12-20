/* Task board: ordered section columns, cards, pointer drag + keyboard move. */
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
  ProjectMember,
  ProjectSection,
  TaskSummary,
} from "~/core/projects/types.ts";
import type { BoardColumn } from "~/core/projects/selectors.ts";
import { dueState } from "~/core/projects/selectors.ts";
import {
  AvatarStack,
  DateBadge,
  LabelChip,
  PriorityGlyph,
  SectionDot,
} from "./badges";
import { taskKey } from "./ui";

export interface TaskBoardProps {
  columns: BoardColumn[];
  sections: ProjectSection[];
  labels: Label[];
  members: ProjectMember[];
  selectedTaskId: string | null;
  permissions: CallerPermissions;
  archived?: boolean;
  today: string;
  loading?: boolean;
  onOpenTask$: QRL<(taskId: string) => void>;
  onQuickAdd$: QRL<(sectionId: string, title: string, open: boolean) => void>;
  onMoveTask$: QRL<(taskId: string, targetSectionId: string, afterTaskId?: string | null) => void>;
  onSectionMenu$: QRL<(action: "rename" | "add-after" | "delete" | "move-left" | "move-right", sectionId: string) => void>;
  onAddSection$: QRL<() => void>;
  onShareTask$?: QRL<(taskId: string) => void>;
}

interface DragState {
  taskId: string;
  x: number;
  y: number;
  overSectionId: string | null;
  afterTaskId: string | null;
}

interface MoveState {
  taskId: string;
  sectionId: string;
  index: number;
}

function findDropTargetAt(
  x: number,
  y: number,
  excludeTaskId: string,
): { sectionId: string | null; afterTaskId: string | null } {
  const el = document.elementFromPoint(x, y);
  const sectionEl = el?.closest<HTMLElement>("[data-pm-section-id]");
  if (!sectionEl) return { sectionId: null, afterTaskId: null };
  const sectionId = sectionEl.getAttribute("data-pm-section-id");
  const cards = Array.from(sectionEl.querySelectorAll<HTMLElement>("[data-pm-task-id]")).filter(
    (card) => card.getAttribute("data-pm-task-id") !== excludeTaskId,
  );
  let afterTaskId: string | null = null;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (y > rect.top + rect.height / 2) {
      afterTaskId = card.getAttribute("data-pm-task-id");
    }
  }
  return { sectionId, afterTaskId };
}

function resolveAssignee(task: TaskSummary, members: ProjectMember[]): ProjectMember | undefined {
  if (!task.assigneeId) return undefined;
  return members.find((m) => m.userId === task.assigneeId);
}

export const TaskBoard = component$<TaskBoardProps>((props) => {
  const drag = useSignal<DragState | null>(null);
  const armed = useSignal<{ taskId: string; x: number; y: number; pointerId: number } | null>(null);
  const move = useSignal<MoveState | null>(null);
  const announcement = useSignal("");
  const openMenuTask = useSignal<string | null>(null);
  const openMenuSection = useSignal<string | null>(null);
  const draggingRef = useSignal<string | null>(null);

  const startMoveMode = $((task: TaskSummary, sectionId: string, index: number) => {
    move.value = { taskId: task.id, sectionId, index };
    const column = props.columns.find((c) => c.section.id === sectionId);
    announcement.value = `Picked up ${taskKey(task)}. ${column?.section.name ?? "Section"}, position ${index + 1} of ${column?.tasks.length ?? 1}.`;
  });

  /** Apply keyboard move state to the board data and emit the move RPC. */
  const commitMove = $((taskId: string, fromSectionId: string, targetSectionId: string, targetIndex: number) => {
    const targetCol = props.columns.find((c) => c.section.id === targetSectionId);
    if (!targetCol) return;
    const sourceCol = props.columns.find((c) => c.section.id === fromSectionId);
    const list = targetCol.tasks.filter((t) => t.id !== taskId);
    const clamped = Math.max(0, Math.min(targetIndex, list.length));
    const afterTaskId = clamped > 0 ? list[clamped - 1]?.id ?? null : null;
    const task = sourceCol?.tasks.find((t) => t.id === taskId) ?? targetCol.tasks.find((t) => t.id === taskId);
    props.onMoveTask$(taskId, targetSectionId, afterTaskId);
    if (task) {
      announcement.value = `Moved ${taskKey(task)} to ${targetCol.section.name}, position ${clamped + 1} of ${list.length + 1}.`;
    }
  });

  const handleCardKeyDown = $(
    (event: KeyboardEvent, task: TaskSummary, sectionId: string, index: number) => {
      const eventTarget = event.target as HTMLElement | null;
      if (eventTarget?.closest("button, a, input, textarea, select")) return;
      if (event.key === "Tab") return;
      const current = move.value;
      if (!current) {
        if (event.key === " " || event.key === "Spacebar") {
          event.preventDefault();
          startMoveMode(task, sectionId, index);
        } else if (event.key === "m" || event.key === "M") {
          event.preventDefault();
          openMenuTask.value = openMenuTask.value === task.id ? null : task.id;
        }
        return;
      }
      if (current.taskId !== task.id) return;
      const columnIndex = props.columns.findIndex((c) => c.section.id === current.sectionId);
      const column = props.columns[columnIndex];
      if (!column) return;
      if (event.key === "Escape") {
        event.preventDefault();
        announcement.value = `Move cancelled for ${taskKey(task)}.`;
        move.value = null;
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const nextIndex = Math.max(
          0,
          Math.min(column.tasks.length - 1, current.index + (event.key === "ArrowDown" ? 1 : -1)),
        );
        move.value = { ...current, index: nextIndex };
        announcement.value = `${column.section.name}, position ${nextIndex + 1} of ${column.tasks.length}.`;
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const dir = event.key === "ArrowRight" ? 1 : -1;
        const nextColumn = props.columns[(columnIndex + dir + props.columns.length) % props.columns.length];
        if (nextColumn) {
          move.value = { taskId: task.id, sectionId: nextColumn.section.id, index: nextColumn.tasks.length };
          announcement.value = `In ${nextColumn.section.name} column, ${nextColumn.tasks.length + 1} tasks.`;
        }
      } else if (event.key === "Enter") {
        event.preventDefault();
        const target = current;
        move.value = null;
        if (target.sectionId !== sectionId) {
          commitMove(task.id, sectionId, target.sectionId, target.index);
        } else {
          const afterTaskId =
            target.index > 0 ? column.tasks.filter((t) => t.id !== task.id)[target.index - 1]?.id ?? null : null;
          props.onMoveTask$(task.id, sectionId, target.index === index ? (column.tasks[index - 1]?.id ?? null) : afterTaskId);
          announcement.value = `Dropped ${taskKey(task)} in ${column.section.name}, position ${target.index + 1}.`;
        }
      }
    },
  );

  /* ---------------- pointer drag ---------------- */

  const onCardPointerDown = $((event: PointerEvent, taskId: string) => {
    if (!props.permissions.editTasks || props.archived) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select")) return;
    if (move.value) return;
    armed.value = { taskId, x: event.clientX, y: event.clientY, pointerId: event.pointerId };
  });

  const onPointerMove = $((event: PointerEvent) => {
    const arm = armed.value;
    if (arm && !drag.value) {
      if (event.pointerId !== arm.pointerId) return;
      const dx = event.clientX - arm.x;
      const dy = event.clientY - arm.y;
      if (Math.hypot(dx, dy) > 4) {
        draggingRef.value = arm.taskId;
        drag.value = { taskId: arm.taskId, x: event.clientX, y: event.clientY, overSectionId: null, afterTaskId: null };
      }
      return;
    }
    const current = drag.value;
    if (!current) return;
    const target = findDropTargetAt(event.clientX, event.clientY, current.taskId);
    drag.value = {
      ...current,
      x: event.clientX,
      y: event.clientY,
      overSectionId: target.sectionId,
      afterTaskId: target.afterTaskId,
    };
  });

  const finishDrag = $((event: PointerEvent, cancelled: boolean) => {
    const current = drag.value;
    if (current) {
      if (!cancelled && current.overSectionId) {
        const task = props.columns.flatMap((c) => c.tasks).find((t) => t.id === current.taskId);
        props.onMoveTask$(current.taskId, current.overSectionId, current.afterTaskId);
        if (task) announcement.value = `Moved ${taskKey(task)}.`;
      }
      drag.value = null;
      armed.value = null;
      draggingRef.value = null;
      return;
    }
    armed.value = null;
  });

  useOnDocument("pointermove", onPointerMove);
  useOnDocument("pointerup", $((event) => finishDrag(event, false)));
  useOnDocument("pointercancel", $((event) => finishDrag(event, true)));

  const draggedTask = drag.value
    ? props.columns.flatMap((c) => c.tasks).find((t) => t.id === drag.value?.taskId)
    : undefined;

  if (props.loading && props.columns.length === 0) {
    return (
      <div aria-busy="true" aria-label="Loading tasks" class="flex min-h-0 flex-1 gap-3 overflow-x-auto p-4">
        {[0, 1, 2].map((i) => (
          <div key={i} class="flex w-[288px] shrink-0 flex-col gap-2 rounded-[var(--radius-md)]">
            <div class="pm-skeleton h-7 w-32 rounded-[var(--radius-sm)]" />
            {[0, 1, 2].map((j) => (
              <div key={j} class="pm-skeleton h-[76px] rounded-[var(--radius-md)]" />
            ))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      <p class="sr-only" aria-live="polite">
        {announcement.value}
      </p>
      <div
        class="flex min-h-0 flex-1 gap-3 overflow-x-auto overflow-y-hidden px-3 py-3 sm:px-4"
        role="region"
        aria-label="Task board"
        data-dragging={drag.value ? "true" : undefined}
      >
        {props.columns.map((column, columnIndex) => {
          const section = column.section;
          const canManage = props.permissions.manageSections && !props.archived;
          const isOver = drag.value?.overSectionId === section.id;
          const menuOpen = openMenuSection.value === section.id;
          return (
            <section
              key={section.id}
              data-pm-section-id={section.id}
              aria-label={`${section.name}, ${column.tasks.length} ${column.tasks.length === 1 ? "task" : "tasks"}`}
              class={cx(
                "pm-column flex max-h-full w-[280px] min-w-[260px] flex-1 shrink-0 flex-col rounded-[var(--radius-md)] border bg-[var(--surface-1)] transition-colors sm:w-[296px]",
                isOver ? "border-[var(--accent-border)] bg-[var(--accent-soft)]" : "border-[var(--border-subtle)]",
              )}
            >
              <header class="flex shrink-0 items-center gap-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
                <SectionDot kind={section.kind} />
                <h2 class="min-w-0 flex-1 truncate text-[12.5px] leading-tight font-semibold text-[var(--text-primary)]">
                  {section.name}
                </h2>
                <span
                  aria-label={`${column.openCount} open ${column.openCount === 1 ? "task" : "tasks"}`}
                  class="font-mono text-[10.5px] leading-none text-[var(--text-tertiary)]"
                >
                  {column.count}
                </span>
                {props.permissions.editTasks && !props.archived ? (
                  <button
                    type="button"
                    aria-label={`Add task to ${section.name}`}
                    onClick$={() => {
                      const sectionEl = document.querySelector<HTMLElement>(
                        `[data-pm-section-id="${CSS.escape(section.id)}"]`,
                      );
                      sectionEl?.querySelector<HTMLInputElement>("[data-pm-quick-add]")?.focus();
                    }}
                    class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    <Icon name="plus" size={13} />
                  </button>
                ) : null}
                {canManage ? (
                  <div class="relative">
                    <button
                      type="button"
                      aria-label={`${section.name} section menu`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick$={() => (openMenuSection.value = menuOpen ? null : section.id)}
                      class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                    >
                      <Icon name="more-horizontal" size={13} />
                    </button>
                    {menuOpen ? (
                      <div
                        role="menu"
                        aria-label={`${section.name} section menu`}
                        class="ui-pop-in absolute top-[calc(100%+4px)] right-0 z-50 min-w-[170px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-1)]"
                      >
                        {[
                          { id: "rename" as const, label: "Rename section" },
                          { id: "move-left" as const, label: "Move left", disabled: columnIndex === 0 },
                          {
                            id: "move-right" as const,
                            label: "Move right",
                            disabled: columnIndex === props.columns.length - 1,
                          },
                          { id: "add-after" as const, label: "Add section after" },
                          { id: "delete" as const, label: "Delete section", danger: true },
                        ].map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            disabled={item.disabled}
                            onClick$={() => {
                              openMenuSection.value = null;
                              props.onSectionMenu$(item.id, section.id);
                            }}
                            class={cx(
                              "flex w-full items-center rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-45",
                              item.danger ? "text-[var(--danger)]" : "text-[var(--text-secondary)]",
                            )}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </header>

              <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2" role="list">
                {column.tasks.length === 0 ? (
                  <p class="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-2.5 py-4 text-center text-[12px] text-[var(--text-tertiary)]">
                    {drag.value ? "Drop tasks here" : "No tasks"}
                  </p>
                ) : (
                  column.tasks.map((task, index) => {
                    const menuOpenForTask = openMenuTask.value === task.id;
                    const moving = move.value?.taskId === task.id;
                    const dragging = drag.value?.taskId === task.id;
                    const isSelected = props.selectedTaskId === task.id;
                    const assignee = resolveAssignee(task, props.members);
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
                    const done = section.kind === "done" || Boolean(task.completedAt);
                    const checklistTotal = task.checklistTotal ?? 0;
                    const checklistDone = task.checklistDone ?? 0;
                    return (
                      <div
                        key={task.id}
                        role="listitem"
                        data-pm-task-id={task.id}
                        class="relative"
                        onPointerDown$={(event) => onCardPointerDown(event, task.id)}
                      >
                        {isOver && drag.value?.afterTaskId === (index === 0 ? null : column.tasks[index - 1]?.id) && drag.value.taskId !== task.id ? (
                          <div aria-hidden="true" class="absolute -top-[5px] right-0 left-0 h-0.5 rounded-full bg-[var(--accent)]" />
                        ) : null}
                        <article
                          aria-current={isSelected ? "true" : undefined}
                          aria-roledescription="draggable task"
                          aria-label={`${taskKey(task)} ${task.title}`}
                          tabIndex={0}
                          onKeyDown$={(event) => handleCardKeyDown(event, task, section.id, index)}
                          class={cx(
                            "group flex cursor-grab flex-col gap-1.5 rounded-[var(--radius-md)] border bg-[var(--surface-1)] p-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                            isSelected
                              ? "border-[var(--accent-border)]"
                              : "border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                            done && "opacity-85",
                            moving && "border-[var(--accent-border)] ring-2 ring-[var(--accent-border)]",
                            dragging && "border-dashed border-[var(--border-strong)] opacity-45",
                          )}
                        >
                          <div class="flex items-start gap-1.5">
                            <button
                              type="button"
                              onClick$={() => props.onOpenTask$(task.id)}
                              class={cx(
                                "min-w-0 flex-1 text-left text-[13px] leading-snug font-medium break-words text-[var(--text-primary)] hover:text-[var(--accent-text)] focus-visible:outline-none",
                                done && "text-[var(--text-secondary)] line-through",
                              )}
                            >
                              {task.title}
                            </button>
                            <div class="relative shrink-0">
                              <button
                                type="button"
                                aria-label={`${taskKey(task)} task menu`}
                                aria-haspopup="menu"
                                aria-expanded={menuOpenForTask}
                                onClick$={(event) => {
                                  event.stopPropagation();
                                  openMenuTask.value = menuOpenForTask ? null : task.id;
                                }}
                                class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] opacity-70 hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                              >
                                <Icon name="more-horizontal" size={13} />
                              </button>
                              {menuOpenForTask ? (
                                <div
                                  role="menu"
                                  aria-label={`${taskKey(task)} task menu`}
                                  class="ui-pop-in absolute top-[calc(100%+4px)] right-0 z-50 min-w-[180px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-1)]"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick$={() => {
                                      openMenuTask.value = null;
                                      props.onOpenTask$(task.id);
                                    }}
                                    class="flex w-full rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]"
                                  >
                                    Open task
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick$={() => {
                                      openMenuTask.value = null;
                                      startMoveMode(task, section.id, index);
                                    }}
                                    class="flex w-full rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]"
                                  >
                                    Move (keyboard)…
                                  </button>
                                  {props.onShareTask$ ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick$={() => {
                                        openMenuTask.value = null;
                                        props.onShareTask$?.(task.id);
                                      }}
                                      class="flex w-full rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]"
                                    >
                                      Share task…
                                    </button>
                                  ) : null}
                                  {props.permissions.editTasks && !props.archived ? (
                                    <>
                                      <div class="my-1 border-t border-[var(--border-subtle)]" />
                                      <p class="px-2 pt-1 pb-0.5 font-mono text-[9.5px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
                                        Move to
                                      </p>
                                      {props.columns.map((target) => (
                                        <button
                                          key={target.section.id}
                                          type="button"
                                          role="menuitem"
                                          disabled={target.section.id === section.id}
                                          onClick$={() => {
                                            openMenuTask.value = null;
                                            props.onMoveTask$(task.id, target.section.id, null);
                                          }}
                                          class="flex w-full items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] disabled:opacity-40"
                                        >
                                          <SectionDot kind={target.section.kind} />
                                          {target.section.name}
                                        </button>
                                      ))}
                                    </>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          {moving ? (
                            <p class="font-mono text-[10.5px] text-[var(--accent-text)]">
                              Moving — arrows choose position, Enter drops, Esc cancels
                            </p>
                          ) : null}

                          <div class="flex flex-wrap items-center gap-1.5">
                            <span class="font-mono text-[10.5px] leading-none text-[var(--text-tertiary)]">
                              {taskKey(task)}
                            </span>
                            {task.priority && task.priority !== "none" ? (
                              <span
                                class={cx(
                                  "inline-flex size-4 items-center justify-center rounded-[var(--radius-sm)]",
                                  task.priority === "urgent"
                                    ? "bg-[var(--danger-soft)]"
                                    : task.priority === "high"
                                      ? "bg-[var(--warning-soft)]"
                                      : task.priority === "medium"
                                        ? "bg-[var(--accent-soft)]"
                                        : "bg-[var(--surface-2)]",
                                )}
                              >
                                <PriorityGlyph priority={task.priority} />
                              </span>
                            ) : null}
                            {task.dueDate ? <DateBadge dueDate={task.dueDate} state={due} done={done} today={props.today} /> : null}
                            {checklistTotal > 0 ? (
                              <span
                                class="inline-flex items-center gap-1 font-mono text-[10.5px] text-[var(--text-tertiary)]"
                                aria-label={`${checklistDone} of ${checklistTotal} checklist items done`}
                              >
                                <Icon name="check-square" size={11} />
                                {checklistDone}/{checklistTotal}
                              </span>
                            ) : null}
                          </div>

                          {taskLabels.length > 0 ? (
                            <div class="flex flex-wrap gap-1">
                              {taskLabels.slice(0, 3).map((label) => (
                                <LabelChip key={label.id} label={label} />
                              ))}
                              {taskLabels.length > 3 ? (
                                <span class="font-mono text-[10px] text-[var(--text-tertiary)]">+{taskLabels.length - 3}</span>
                              ) : null}
                            </div>
                          ) : null}

                          {assignee || task.assigneeId ? (
                            <div class="flex items-center justify-end">
                              {assignee ? (
                                <AvatarStack members={[assignee]} max={1} size="xs" />
                              ) : (
                                <span class="inline-flex size-5 items-center justify-center rounded-full border border-dashed border-[var(--border-strong)] font-mono text-[9px] text-[var(--text-tertiary)]">
                                  {(task.assigneeId ?? "?").slice(0, 2).toUpperCase()}
                                </span>
                              )}
                            </div>
                          ) : null}
                        </article>
                      </div>
                    );
                  })
                )}
                {isOver && drag.value?.afterTaskId === (column.tasks.at(-1)?.id ?? null) && column.tasks.length > 0 && drag.value.taskId !== column.tasks.at(-1)?.id ? (
                  <div aria-hidden="true" class="h-0.5 rounded-full bg-[var(--accent)]" />
                ) : null}
              </div>

              <BoardComposer
                sectionId={section.id}
                sectionName={section.name}
                disabled={!props.permissions.editTasks || props.archived === true}
                onQuickAdd$={props.onQuickAdd$}
              />
            </section>
          );
        })}

        {props.permissions.manageSections && !props.archived ? (
          <button
            type="button"
            onClick$={() => props.onAddSection$()}
            class="flex h-10 w-[220px] shrink-0 items-center justify-center gap-1.5 self-start rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] text-[12.5px] font-medium text-[var(--text-tertiary)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name="plus" size={14} />
            Add section
          </button>
        ) : null}
      </div>

      {drag.value && draggedTask ? (
        <div
          class="pm-drag-overlay w-[260px]"
          style={{ transform: `translate3d(${drag.value.x + 8}px, ${drag.value.y + 8}px, 0)` }}
          aria-hidden="true"
        >
          <article class="rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-2)] p-2.5 shadow-[var(--shadow-2)]">
            <div class="flex items-center gap-1.5">
              <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">{taskKey(draggedTask)}</span>
              <span class="truncate text-[13px] font-medium text-[var(--text-primary)]">{draggedTask.title}</span>
            </div>
          </article>
        </div>
      ) : null}
    </>
  );
});

/** Inline quick-add composer at the bottom of each column. Enter adds and
 * keeps focus for rapid entry; Shift+Enter adds and opens the task panel. */
const BoardComposer = component$<{
  sectionId: string;
  sectionName: string;
  disabled: boolean;
  onQuickAdd$: QRL<(sectionId: string, title: string, open: boolean) => void>;
}>((props) => {
  const value = useSignal("");
  const inputRef = useSignal<HTMLInputElement>();

  const submit = $((openPanel: boolean) => {
    const title = value.value.trim();
    if (!title) return;
    props.onQuickAdd$(props.sectionId, title, openPanel);
    value.value = "";
    inputRef.value?.focus();
  });

  if (props.disabled) {
    return (
      <div class="border-t border-[var(--border-subtle)] px-2.5 py-2 text-[11.5px] text-[var(--text-tertiary)]">
        Read-only
      </div>
    );
  }

  return (
    <div class="shrink-0 border-t border-[var(--border-subtle)] p-2">
      <div class="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 focus-within:border-[var(--accent-border)]">
        <Icon name="plus" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
        <input
          ref={inputRef}
          data-pm-quick-add
          type="text"
          value={value.value}
          aria-label={`Add task to ${props.sectionName}`}
          placeholder="Add task…"
          maxLength={200}
          onInput$={(event) => (value.value = (event.target as HTMLInputElement).value)}
          onKeyDown$={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submit(event.shiftKey);
            } else if (event.key === "Escape") {
              value.value = "";
              inputRef.value?.blur();
            }
          }}
          class="h-8 min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
        />
      </div>
    </div>
  );
});

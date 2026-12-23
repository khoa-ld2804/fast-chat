/* Task board drag/move state types and DOM hit-testing helpers. */
import type { ProjectMember, TaskSummary } from "~/core/projects/types.ts";

export interface DragState {
  taskId: string;
  x: number;
  y: number;
  overSectionId: string | null;
  afterTaskId: string | null;
}

export interface MoveState {
  taskId: string;
  sectionId: string;
  index: number;
}

export function findDropTargetAt(
  x: number,
  y: number,
  excludeTaskId: string,
): { sectionId: string | null; afterTaskId: string | null } {
  const el = document.elementFromPoint(x, y);
  const sectionEl = el?.closest<HTMLElement>("[data-pm-section-id]");
  if (!sectionEl) return { sectionId: null, afterTaskId: null };
  const sectionId = sectionEl.getAttribute("data-pm-section-id");
  const cards = Array.from(
    sectionEl.querySelectorAll<HTMLElement>("[data-pm-task-id]"),
  ).filter((card) => card.getAttribute("data-pm-task-id") !== excludeTaskId);
  let afterTaskId: string | null = null;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (y > rect.top + rect.height / 2) {
      afterTaskId = card.getAttribute("data-pm-task-id");
    }
  }
  return { sectionId, afterTaskId };
}

export function resolveAssignee(
  task: TaskSummary,
  members: ProjectMember[],
): ProjectMember | undefined {
  if (!task.assigneeId) return undefined;
  return members.find((m) => m.userId === task.assigneeId);
}

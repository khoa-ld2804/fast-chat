/* Pure move / ordering state helpers for board sections and tasks.
 * MoveTask takes target_section_id + after_task_id (null = first) +
 * base_version (docs/13 §5.1). */
import { compareRank, rankForPlacement, rebalanceRanks } from "./rank.ts";
import type { ProjectSection, Task } from "./types.ts";
import { SECTION_KINDS } from "./types.ts";

export interface OrderedTaskMove {
  taskId: string;
  targetSectionId: string;
  afterTaskId: string | null;
  baseVersion: number;
}

export interface MovePlan {
  ok: true;
  rank: string;
  /** True when the target section differs from the task's current section. */
  sectionChanged: boolean;
  targetSectionKind: ProjectSection["kind"];
  /** Populated when overlapping rank strings require a deterministic rewrite. */
  rebalance?: Record<string, string>;
  /** Whether moving into/out of a DONE section changes completion. */
  completedChange: "completed" | "reopened" | null;
}

export interface MovePlanError {
  ok: false;
  reason: "task_not_found" | "section_not_found" | "anchor_not_found" | "version_conflict" | "rank_overflow";
  retryable?: boolean;
  currentRevision?: number;
}

export type MovePlanResult = MovePlan | MovePlanError;

/**
 * Compute the target rank + completion change for moving `task` into
 * `targetSectionId` after `afterTaskId` within a project's current tasks.
 * Returns `anchor_not_found` (retryable) if the anchor vanished.
 */
export function planTaskMove(
  tasks: readonly Task[],
  sections: readonly ProjectSection[],
  move: OrderedTaskMove,
): MovePlanResult {
  const task = tasks.find((t) => t.id === move.taskId && !t.deletedAt);
  if (!task) return { ok: false, reason: "task_not_found" };
  const target = sections.find((s) => s.id === move.targetSectionId);
  if (!target) return { ok: false, reason: "section_not_found" };
  if (task.version !== move.baseVersion) {
    return { ok: false, reason: "version_conflict", currentRevision: task.version };
  }
  const sectionTasks = tasks
    .filter((t) => t.sectionId === target.id && !t.deletedAt && t.id !== task.id)
    .sort(compareRank);
  if (move.afterTaskId !== null && !sectionTasks.some((t) => t.id === move.afterTaskId)) {
    return { ok: false, reason: "anchor_not_found", retryable: true };
  }
  const ordered = sectionTasks.map((t) => ({ id: t.id, rank: t.rank }));
  let rank: string | null;
  try {
    rank = rankForPlacement(ordered, task.id, move.afterTaskId);
  } catch {
    // Midpoint overflow: rebalance the target section deterministically.
    const sequence = [...sectionTasks];
    const insertAt =
      move.afterTaskId === null
        ? 0
        : sequence.findIndex((t) => t.id === move.afterTaskId) + 1;
    sequence.splice(insertAt, 0, task);
    const rebalance = rebalanceRanks(sequence.map((t) => t.id));
    return {
      ok: true,
      rank: rebalance[task.id],
      sectionChanged: task.sectionId !== target.id,
      targetSectionKind: target.kind,
      rebalance,
      completedChange: completionChange(task.sectionId, target, sections),
    };
  }
  if (rank === null) return { ok: false, reason: "anchor_not_found", retryable: true };
  return {
    ok: true,
    rank,
    sectionChanged: task.sectionId !== target.id,
    targetSectionKind: target.kind,
    completedChange: completionChange(task.sectionId, target, sections),
  };
}

function completionChange(
  previousSectionId: string,
  target: ProjectSection,
  sections: readonly ProjectSection[],
): "completed" | "reopened" | null {
  const previous = sections.find((s) => s.id === previousSectionId);
  const wasDone = previous?.kind === "done";
  const isDone = target.kind === "done";
  if (!wasDone && isDone) return "completed";
  if (wasDone && !isDone) return "reopened";
  return null;
}

/** Apply a move plan optimistically to a task list (immutable). */
export function applyTaskMove(
  tasks: readonly Task[],
  move: OrderedTaskMove,
  plan: MovePlan,
  nowIso: string,
): Task[] {
  const rebalance = plan.rebalance;
  return tasks.map((task) => {
    if (task.id === move.taskId) {
      return {
        ...task,
        sectionId: move.targetSectionId,
        rank: plan.rank,
        version: task.version + 1,
        updatedAt: nowIso,
        completedAt:
          plan.completedChange === "completed"
            ? nowIso
            : plan.completedChange === "reopened"
              ? null
              : task.completedAt,
      };
    }
    if (rebalance && rebalance[task.id] && task.sectionId === move.targetSectionId) {
      return { ...task, rank: rebalance[task.id] };
    }
    return task;
  });
}

export interface SectionMovePlan {
  ok: true;
  rank: string;
  rebalance?: Record<string, string>;
}

export interface SectionMoveError {
  ok: false;
  reason: "section_not_found" | "anchor_not_found" | "version_conflict";
  retryable?: boolean;
  currentRevision?: number;
}

/** Plan a section reorder after `afterSectionId` (null = first). */
export function planSectionMove(
  sections: readonly ProjectSection[],
  sectionId: string,
  afterSectionId: string | null,
  baseVersion: number,
): SectionMovePlan | SectionMoveError {
  const section = sections.find((s) => s.id === sectionId);
  if (!section) return { ok: false, reason: "section_not_found" };
  if (section.version !== baseVersion) {
    return { ok: false, reason: "version_conflict", currentRevision: section.version };
  }
  const ordered = [...sections].sort(compareRank).filter((s) => s.id !== sectionId);
  if (afterSectionId !== null && !ordered.some((s) => s.id === afterSectionId)) {
    return { ok: false, reason: "anchor_not_found", retryable: true };
  }
  try {
    const rank = rankForPlacement(
      ordered.map((s) => ({ id: s.id, rank: s.rank })),
      sectionId,
      afterSectionId,
    );
    if (rank === null) return { ok: false, reason: "anchor_not_found", retryable: true };
    return { ok: true, rank };
  } catch {
    const index =
      afterSectionId === null
        ? 0
        : ordered.findIndex((s) => s.id === afterSectionId) + 1;
    const sequence = [...ordered];
    sequence.splice(index, 0, section);
    const rebalance = rebalanceRanks(sequence.map((s) => s.id));
    return { ok: true, rank: rebalance[sectionId], rebalance };
  }
}

export interface SectionDeleteCheck {
  ok: true;
  needsTarget: boolean;
  targetSectionId?: string;
}

export interface SectionDeleteError {
  ok: false;
  reason:
    | "section_not_found"
    | "last_section_required"
    | "section_not_empty"
    | "invalid_target_section";
}

/**
 * Validate deleting a section: each kind keeps ≥1 section; DONE may only be
 * deleted if another DONE exists; sections containing tasks require a target
 * section (and deleting a DONE section cannot move tasks into another DONE?
 * tasks moved to target must preserve subsection? docs only require target).
 */
export function checkSectionDelete(
  sections: readonly ProjectSection[],
  tasks: readonly Task[],
  sectionId: string,
  targetSectionId?: string | null,
): SectionDeleteCheck | SectionDeleteError {
  const section = sections.find((s) => s.id === sectionId);
  if (!section) return { ok: false, reason: "section_not_found" };
  const sameKind = sections.filter((s) => s.id !== sectionId && s.kind === section.kind);
  if (sameKind.length === 0) {
    return { ok: false, reason: "last_section_required" };
  }
  const count = tasks.filter((t) => t.sectionId === sectionId && !t.deletedAt).length;
  const hasTarget = targetSectionId !== undefined && targetSectionId !== null && targetSectionId !== "";
  if (hasTarget) {
    if (!sections.some((s) => s.id === targetSectionId) || targetSectionId === sectionId) {
      return { ok: false, reason: "invalid_target_section" };
    }
  }
  if (count > 0 && !hasTarget) {
    return { ok: false, reason: "section_not_empty" };
  }
  return {
    ok: true,
    needsTarget: count > 0,
    ...(hasTarget ? { targetSectionId: targetSectionId as string } : {}),
  };
}

/** Validate a section kind change doesn't remove the last section of a kind. */
export function checkSectionKindChange(
  sections: readonly ProjectSection[],
  sectionId: string,
  nextKind: ProjectSection["kind"],
): { ok: true } | { ok: false; reason: "last_section_required" } {
  const section = sections.find((s) => s.id === sectionId);
  if (!section || section.kind === nextKind) return { ok: true };
  if (SECTION_KINDS.includes(nextKind)) {
    const remaining = sections.filter((s) => s.id !== sectionId && s.kind === section.kind);
    if (remaining.length === 0) return { ok: false, reason: "last_section_required" };
  }
  return { ok: true };
}

/** Build initial rank map for default seeded sections. */
export function initialSectionRanks(sections: readonly Pick<ProjectSection, "id">[]): Record<string, string> {
  return rebalanceRanks(sections.map((s) => s.id));
}

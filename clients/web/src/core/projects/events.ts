/* ProjectEvent sequencing, reducers + notification summary helpers.
 * Pure TS: mirrors docs/13 §3.6/§7.1-7.3. Events carry strictly contiguous
 * per-project `seq`; gaps buffer until SyncProject fills them. */
import { compareRank } from "./rank.ts";
import type {
  Label,
  NotificationSummary,
  Project,
  ProjectEvent,
  ProjectEventType,
  ProjectSection,
  ProjectView,
  Task,
  TaskComment,
} from "./types.ts";

/* ---------------- sequencer ---------------- */

export interface SequencerIngest {
  /** Events safe to apply now, in seq order. */
  apply: ProjectEvent[];
  /** True when a seq gap is pending (caller should SyncProject). */
  gap: boolean;
  /** Duplicate/stale event ignored. */
  duplicate: boolean;
}

/**
 * WHY sequence on the client instead of applying live events directly:
 * Centrifugo delivery is best-effort and can duplicate, reorder, or skip events
 * around reconnects/joins. Project events are contiguous per project (`seq`),
 * so the sequencer only applies the next expected event, buffers a bounded
 * future window, and signals `gap` so the controller calls SyncProject instead
 * of showing out-of-order task state. Dupes are ignored; snapshots reset the
 * cursor because old events are no longer relevant after a full snapshot.
 */
export class ProjectEventSequencer {
  private readonly projectId: string;
  private lastSeq: number;
  private readonly buffer = new Map<number, ProjectEvent>();
  private gapDetected = false;

  constructor(projectId: string, initialSeq = 0) {
    this.projectId = projectId;
    this.lastSeq = initialSeq;
  }

  get seq(): number {
    return this.lastSeq;
  }

  get hasGap(): boolean {
    return this.gapDetected;
  }

  get pendingCount(): number {
    return this.buffer.size;
  }

  reset(seq: number): void {
    this.lastSeq = seq;
    this.buffer.clear();
    this.gapDetected = false;
  }

  /** Accept one live event (must belong to this project). */
  ingest(event: ProjectEvent): SequencerIngest {
    if (event.projectId !== this.projectId) {
      return { apply: [], gap: this.gapDetected, duplicate: true };
    }
    if (event.seq <= this.lastSeq) {
      return { apply: [], gap: this.gapDetected, duplicate: true };
    }
    if (event.seq === this.lastSeq + 1) {
      const out: ProjectEvent[] = [event];
      this.lastSeq = event.seq;
      while (this.buffer.has(this.lastSeq + 1)) {
        const next = this.buffer.get(this.lastSeq + 1)!;
        this.buffer.delete(this.lastSeq + 1);
        out.push(next);
        this.lastSeq = next.seq;
      }
      if (this.buffer.size === 0) this.gapDetected = false;
      return { apply: out, gap: this.gapDetected, duplicate: false };
    }
    // Future event: buffer and flag gap.
    if (this.buffer.size < 512) this.buffer.set(event.seq, event);
    this.gapDetected = true;
    return { apply: [], gap: true, duplicate: false };
  }

  /** Apply the result of a SyncProject call (events ordered by server). */
  applySync(
    events: readonly ProjectEvent[],
    nextSeq: number,
    hasMore: boolean,
    fullSnapshot: boolean,
  ): { apply: ProjectEvent[]; needsResync: boolean } {
    if (fullSnapshot) {
      this.reset(nextSeq);
      this.gapDetected = hasMore;
      return { apply: [], needsResync: true };
    }
    const apply: ProjectEvent[] = [];
    const ordered = [...events].sort((a, b) => a.seq - b.seq);
    for (const event of ordered) {
      if (event.projectId !== this.projectId) continue;
      if (event.seq <= this.lastSeq) continue;
      if (event.seq === this.lastSeq + 1) {
        apply.push(event);
        this.lastSeq = event.seq;
        while (this.buffer.has(this.lastSeq + 1)) {
          const next = this.buffer.get(this.lastSeq + 1)!;
          this.buffer.delete(this.lastSeq + 1);
          apply.push(next);
          this.lastSeq = next.seq;
        }
      } else {
        this.buffer.set(event.seq, event);
      }
    }
    if (nextSeq > this.lastSeq && apply.length === 0) {
      this.gapDetected = true;
    } else if (this.buffer.size === 0 && !hasMore) {
      this.gapDetected = false;
    }
    return { apply, needsResync: false };
  }
}

/* ---------------- event type guards ---------------- */

export function eventTouchesTask(event: ProjectEvent): boolean {
  return (
    event.type === "task_created" ||
    event.type === "task_updated" ||
    event.type === "task_moved" ||
    event.type === "task_deleted"
  );
}

export function eventTouchesComment(event: ProjectEvent): boolean {
  return (
    event.type === "comment_created" ||
    event.type === "comment_updated" ||
    event.type === "comment_deleted"
  );
}

export function eventTouchesStructure(event: ProjectEvent): boolean {
  return (
    event.type === "project_updated" ||
    event.type === "project_deleted" ||
    event.type === "section_created" ||
    event.type === "section_updated" ||
    event.type === "section_deleted" ||
    event.type === "label_created" ||
    event.type === "label_updated" ||
    event.type === "label_deleted"
  );
}

export function eventActivityType(type: ProjectEventType): string {
  return type;
}

/* ---------------- reducers ---------------- */

/** Apply a ProjectEvent to a ProjectView (immutably). Members are not carried
 * in events; callers refetch membership on access changes. */
export function applyProjectEventToView(view: ProjectView, event: ProjectEvent): ProjectView {
  if (event.projectId !== view.project.id) return view;
  switch (event.type) {
    case "project_updated": {
      if (!event.project) return { ...view, activitySeq: Math.max(view.activitySeq, event.seq) };
      const nextProject = mergeProject(view.project, event.project);
      return {
        ...view,
        project: nextProject,
        activitySeq: Math.max(view.activitySeq, event.seq, nextProject.activitySeq),
      };
    }
    case "project_deleted":
      return {
        ...view,
        project: { ...view.project, deletedAt: event.project?.deletedAt ?? new Date(event.sentAtMs ?? Date.now()).toISOString() },
        activitySeq: Math.max(view.activitySeq, event.seq),
      };
    case "section_created":
    case "section_updated": {
      if (!event.section) return bumpSeq(view, event);
      return bumpSeq(
        { ...view, sections: upsertById(view.sections, event.section).sort(compareRank) },
        event,
      );
    }
    case "section_deleted": {
      const id = event.sectionDeleted?.id ?? event.section?.id;
      if (!id) return bumpSeq(view, event);
      return bumpSeq(
        { ...view, sections: view.sections.filter((s) => s.id !== id) },
        event,
      );
    }
    case "label_created":
    case "label_updated": {
      if (!event.label) return bumpSeq(view, event);
      return bumpSeq({ ...view, labels: upsertById(view.labels, event.label) }, event);
    }
    case "label_deleted": {
      const id = event.labelDeleted?.id ?? event.label?.id;
      if (!id) return bumpSeq(view, event);
      return bumpSeq({ ...view, labels: view.labels.filter((l) => l.id !== id) }, event);
    }
    case "task_created":
    case "task_updated":
    case "task_moved": {
      if (!event.task) return bumpSeq(view, event);
      const project = syncOpenTaskCount(view.project, event);
      return bumpSeq({ ...view, project }, event);
    }
    case "task_deleted":
      return bumpSeq({ ...view, project: syncOpenTaskCount(view.project, event) }, event);
    default:
      return bumpSeq(view, event);
  }
}

function bumpSeq(view: ProjectView, event: ProjectEvent): ProjectView {
  return {
    ...view,
    activitySeq: Math.max(view.activitySeq, event.seq),
    project: { ...view.project, activitySeq: Math.max(view.project.activitySeq, event.seq) },
  };
}

function mergeProject(current: Project, incoming: Project): Project {
  // Preserve local-only fields when the incoming snapshot lacks them.
  return {
    ...incoming,
    callerPermissions: incoming.callerPermissions ?? current.callerPermissions,
    openTaskCount: incoming.openTaskCount ?? current.openTaskCount,
    memberCount: incoming.memberCount ?? current.memberCount,
    leadName: incoming.leadName ?? current.leadName,
    leadHandle: incoming.leadHandle ?? current.leadHandle,
  };
}

function syncOpenTaskCount(project: Project, event: ProjectEvent): Project {
  if (event.project?.openTaskCount !== undefined) {
    return { ...project, openTaskCount: event.project.openTaskCount };
  }
  if (event.task && event.task.watching !== undefined) {
    // per-caller watch state changes do not affect open task counts
  }
  return {
    ...project,
    activitySeq: Math.max(project.activitySeq, event.seq),
  };
}

function upsertById<T extends { id: string }>(items: readonly T[], next: T): T[] {
  const index = items.findIndex((item) => item.id === next.id);
  if (index < 0) return [...items, next];
  return items.map((item, i) => (i === index ? next : item));
}

/** Apply a project event to the flat task list (immutably). */
export function applyProjectEventToTasks(tasks: readonly Task[], event: ProjectEvent): Task[] {
  switch (event.type) {
    case "task_created":
    case "task_updated":
    case "task_moved": {
      if (!event.task) return tasks as Task[];
      const index = tasks.findIndex((t) => t.id === event.task!.id);
      if (index < 0) return [...tasks, event.task];
      return tasks.map((t, i) => (i === index ? event.task! : t));
    }
    case "task_deleted": {
      const id = event.taskDeleted?.taskId ?? event.task?.id;
      if (!id) return tasks as Task[];
      if (event.task) {
        return tasks.map((t) => (t.id === id ? event.task! : t));
      }
      // Soft delete event without snapshot: drop from active list.
      return tasks.filter((t) => t.id !== id);
    }
    case "project_deleted":
      return [];
    default:
      return tasks as Task[];
  }
}

export interface TaskDetailCache {
  task: Task;
  comments: Record<string, TaskComment>;
  commentOrder: string[];
}

/** Apply a project event to a cached task detail + comment timeline. */
export function applyProjectEventToDetail(
  detail: TaskDetailCache | null,
  event: ProjectEvent,
): TaskDetailCache | null {
  if (!detail) return null;
  const taskId = detail.task.id;
  switch (event.type) {
    case "task_updated":
    case "task_moved": {
      if (!event.task || event.task.id !== taskId) return detail;
      return { ...detail, task: event.task };
    }
    case "task_deleted": {
      const id = event.taskDeleted?.taskId ?? event.task?.id;
      if (id !== taskId) return detail;
      if (event.task) return { ...detail, task: event.task };
      return null;
    }
    case "comment_created":
    case "comment_updated":
    case "comment_deleted": {
      if (!event.comment || event.comment.taskId !== taskId) return detail;
      return applyCommentToCache(detail, event.comment);
    }
    default:
      return detail;
  }
}

export function applyCommentToCache(
  detail: TaskDetailCache,
  comment: TaskComment,
): TaskDetailCache {
  const exists = detail.comments[comment.id];
  const comments = { ...detail.comments, [comment.id]: comment };
  const commentOrder = exists
    ? detail.commentOrder
    : [...detail.commentOrder, comment.id].sort((a, b) => {
        const ca = comments[a];
        const cb = comments[b];
        if (!ca || !cb) return 0;
        return ca.createdAt < cb.createdAt ? -1 : ca.createdAt > cb.createdAt ? 1 : 0;
      });
  return { ...detail, comments, commentOrder };
}

/** Flat chronological comment order (createdAt ascending, id tiebreak). */
export function sortComments(comments: readonly TaskComment[]): TaskComment[] {
  return [...comments].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Merge ListTaskComments pages by id, preserving chronological order. */
export function mergeCommentPages(
  existing: readonly TaskComment[],
  incoming: readonly TaskComment[],
): TaskComment[] {
  const map = new Map<string, TaskComment>();
  for (const c of existing) map.set(c.id, c);
  for (const c of incoming) {
    const prior = map.get(c.id);
    // Keep higher version (or server tombstone) over stale copy.
    if (!prior || c.version >= prior.version) map.set(c.id, c);
  }
  return sortComments([...map.values()]);
}

/* ---------------- notification summary ---------------- */

export function notificationSummaryReducer(
  summary: NotificationSummary,
  change: { unreadCount?: number; latestNotification?: NotificationSummary["latestNotification"]; readIds?: string[] },
): NotificationSummary {
  const latest =
    change.latestNotification !== undefined
      ? change.latestNotification
      : summary.latestNotification;
  return {
    unreadCount: Math.max(0, change.unreadCount ?? summary.unreadCount),
    ...(latest ? { latestNotification: latest } : {}),
  };
}

export function accessChangeRevokesProject(change: {
  access: "granted" | "revoked";
}): boolean {
  return change.access === "revoked";
}

/** Merge ListTasks pages by id (dedupe + version precedence). */
export function mergeTasks(
  existing: readonly Task[],
  incoming: readonly Task[],
): Task[] {
  const map = new Map<string, Task>();
  for (const t of existing) map.set(t.id, t);
  for (const t of incoming) {
    const prior = map.get(t.id);
    if (!prior || t.version >= prior.version) map.set(t.id, t);
  }
  return [...map.values()];
}

/** Merge sections by id, keeping server versions and ordered by rank. */
export function mergeSections(
  existing: readonly ProjectSection[],
  incoming: readonly ProjectSection[],
): ProjectSection[] {
  const map = new Map<string, ProjectSection>();
  for (const s of existing) map.set(s.id, s);
  for (const s of incoming) map.set(s.id, s);
  return [...map.values()].sort(compareRank);
}

export function replaceLabel(labels: readonly Label[], label: Label): Label[] {
  return upsertById(labels, label);
}

/** Derive the canonical project channel name for a project id. */
export function projectEventChannel(projectId: string): string {
  return `project:${projectId}`;
}

/** Whether a channel string belongs to a project feed. */
export function isProjectEventChannel(channel: string): boolean {
  return channel.startsWith("project:") && channel.length > "project:".length;
}

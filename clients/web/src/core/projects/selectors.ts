/* Pure selectors/filters/search helpers for project management views. */
import { compareRank } from "./rank.ts";
import {
  PRIORITY_ORDER,
  type Label,
  type Notification,
  type ProjectSection,
  type SectionKind,
  type TaskPriority,
  type TaskSort,
  type TaskSummary,
} from "./types.ts";

export type AssigneeFilter = "any" | "me" | "unassigned" | (string & {});
export type DueWindow = "any" | "overdue" | "today" | "week" | "month" | "none";
export type StatusFilter = "open" | "completed" | "all";

export interface TaskFilter {
  query: string;
  assignee: AssigneeFilter;
  labelIds: string[];
  priorities: TaskPriority[];
  sectionKind: SectionKind | "any";
  due: DueWindow;
  status: StatusFilter;
}

export const DEFAULT_TASK_FILTER: TaskFilter = {
  query: "",
  assignee: "any",
  labelIds: [],
  priorities: [],
  sectionKind: "any",
  due: "any",
  status: "open",
};

export interface TaskFilterContext {
  sections: readonly ProjectSection[];
  labels?: readonly Label[];
  viewerId?: string;
  /** Local calendar date `YYYY-MM-DD` (defaults to today if omitted). */
  today?: string;
}

export function localDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function isTaskDone(task: Pick<TaskSummary, "completedAt" | "sectionId">, sections: readonly ProjectSection[]): boolean {
  if (task.completedAt) return true;
  const section = sections.find((s) => s.id === task.sectionId);
  return section?.kind === "done";
}

export type DueState = "none" | "overdue" | "today" | "soon" | "later";

export function dueState(dueDate: string | null | undefined, today: string = localDateIso()): DueState {
  if (!dueDate) return "none";
  if (dueDate < today) return "overdue";
  if (dueDate === today) return "today";
  if (dueDate <= addDaysIso(today, 7)) return "soon";
  return "later";
}

export function formatDueLabel(dueDate: string | null | undefined, today: string = localDateIso()): string {
  if (!dueDate) return "";
  const state = dueState(dueDate, today);
  if (state === "today") return "Today";
  if (state === "overdue") {
    // Relative days overdue.
    const [y, m, d] = today.split("-").map(Number);
    const [dy, dm, dd] = dueDate.split("-").map(Number);
    const diff = Math.round(
      (Date.UTC(y, (m ?? 1) - 1, d ?? 1) - Date.UTC(dy, (dm ?? 1) - 1, dd ?? 1)) / 86400000,
    );
    return diff === 1 ? "Yesterday" : `${diff}d overdue`;
  }
  if (dueDate === addDaysIso(today, 1)) return "Tomorrow";
  return dueDate.slice(5).replace("-", "/");
}

export function matchesQuery(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return haystack.toLowerCase().includes(q);
}

/** Filter tasks per TaskFilter. Pure; never mutates inputs. */
export function filterTasks(
  tasks: readonly TaskSummary[],
  filter: TaskFilter,
  ctx: TaskFilterContext,
): TaskSummary[] {
  const today = ctx.today ?? localDateIso();
  const weekEnd = addDaysIso(today, 7);
  const monthEnd = addDaysIso(today, 30);
  const labelNameById = new Map((ctx.labels ?? []).map((l) => [l.id, l.name]));
  return tasks.filter((task) => {
    if (task.deletedAt) return false;
    const done = isTaskDone(task, ctx.sections);
    if (filter.status === "open" && done) return false;
    if (filter.status === "completed" && !done) return false;

    const section = ctx.sections.find((s) => s.id === task.sectionId);
    if (filter.sectionKind !== "any" && section?.kind !== filter.sectionKind) return false;

    if (filter.assignee === "me") {
      if (!ctx.viewerId || task.assigneeId !== ctx.viewerId) return false;
    } else if (filter.assignee === "unassigned") {
      if (task.assigneeId !== null && task.assigneeId !== undefined) return false;
    } else if (filter.assignee !== "any") {
      if (task.assigneeId !== filter.assignee) return false;
    }

    if (filter.labelIds.length > 0) {
      const have = new Set(task.labelIds ?? []);
      // Any-of semantics for label facets? Use all-of: every selected label.
      if (!filter.labelIds.every((id) => have.has(id))) return false;
    }

    if (filter.priorities.length > 0 && !filter.priorities.includes(task.priority)) {
      return false;
    }

    if (filter.due !== "any") {
      if (filter.due === "none") {
        if (task.dueDate) return false;
      } else if (!task.dueDate) {
        return false;
      } else if (filter.due === "overdue") {
        if (!(task.dueDate < today) || done) return false;
      } else if (filter.due === "today") {
        if (task.dueDate !== today) return false;
      } else if (filter.due === "week") {
        if (task.dueDate < today || task.dueDate > weekEnd) return false;
      } else if (filter.due === "month") {
        if (task.dueDate < today || task.dueDate > monthEnd) return false;
      }
    }

    if (filter.query.trim()) {
      const names = (task.labels ?? [])
        .map((l) => l.name)
        .concat((task.labelIds ?? []).map((id) => labelNameById.get(id) ?? ""));
      const haystack = [task.title, task.descriptionMarkdown ?? "", names.join(" ")].join("\n");
      if (!matchesQuery(haystack, filter.query)) return false;
    }
    return true;
  });
}

export function hasActiveFilters(filter: TaskFilter): boolean {
  return (
    filter.query.trim() !== "" ||
    filter.assignee !== "any" ||
    filter.labelIds.length > 0 ||
    filter.priorities.length > 0 ||
    filter.sectionKind !== "any" ||
    filter.due !== "any" ||
    filter.status !== "open"
  );
}

/** Sort tasks per List view sort (docs/13 §5.1 / §6 ListTasks sort). Done
 * tasks sort after open tasks for due/priority sorts; null due dates last. */
export function sortTasks(
  tasks: readonly TaskSummary[],
  sort: TaskSort,
  sections: readonly ProjectSection[] = [],
): TaskSummary[] {
  void sections;
  const copy = [...tasks];
  if (sort === "board") {
    return copy.sort(compareRank);
  }
  if (sort === "due") {
    return copy.sort((a, b) => {
      const da = a.dueDate ?? "9999-12-31";
      const db = b.dueDate ?? "9999-12-31";
      if (da !== db) return da < db ? -1 : 1;
      return compareRank(a, b);
    });
  }
  if (sort === "priority") {
    return copy.sort((a, b) => {
      const pa = PRIORITY_ORDER[a.priority] ?? 0;
      const pb = PRIORITY_ORDER[b.priority] ?? 0;
      if (pa !== pb) return pb - pa;
      return compareRank(a, b);
    });
  }
  // updated (newest first); fall back to board rank when timestamps tie.
  return copy.sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    return compareRank(a, b);
  });
}

export function sortSections(sections: readonly ProjectSection[]): ProjectSection[] {
  return [...sections].sort(compareRank);
}

export interface BoardColumn {
  section: ProjectSection;
  tasks: TaskSummary[];
  count: number;
  doneCount: number;
  openCount: number;
}

/** Group tasks into ordered board columns. Tasks with unknown sections are
 * dropped from columns (defensive against stale caches). */
export function buildBoardColumns(
  sections: readonly ProjectSection[],
  tasks: readonly TaskSummary[],
): BoardColumn[] {
  const ordered = sortSections(sections);
  const bySection = new Map<string, TaskSummary[]>();
  for (const section of ordered) bySection.set(section.id, []);
  for (const task of tasks) {
    if (task.deletedAt) continue;
    const bucket = bySection.get(task.sectionId);
    if (bucket) bucket.push(task);
  }
  return ordered.map((section) => {
    const list = (bySection.get(section.id) ?? []).sort(compareRank);
    const doneCount = section.kind === "done" ? list.length : 0;
    return {
      section,
      tasks: list,
      count: list.length,
      doneCount,
      openCount: list.length - doneCount,
    };
  });
}

/** Group flat tasks for List view: open sections in board order, then Done;
 * completed tasks are grouped under their section or a Completed group. */
export interface ListGroup {
  key: string;
  label: string;
  kind: SectionKind;
  sectionId?: string;
  tasks: TaskSummary[];
}

export function buildListGroups(
  sections: readonly ProjectSection[],
  tasks: readonly TaskSummary[],
  sort: TaskSort = "board",
): ListGroup[] {
  const ordered = sortSections(sections);
  const sorted = sortTasks(tasks, sort, sections);
  const groups: ListGroup[] = [];
  for (const section of ordered) {
    const inSection = sorted.filter((t) => t.sectionId === section.id && !t.deletedAt);
    if (inSection.length === 0) continue;
    groups.push({
      key: section.id,
      label: section.name,
      kind: section.kind,
      sectionId: section.id,
      tasks: inSection,
    });
  }
  return groups;
}

/** Search-hit/highlight tokenizer: splits query into folded terms. */
export function highlightTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function filterMyTasks(
  tasks: readonly TaskSummary[],
  viewerId: string,
  status: StatusFilter = "open",
  sectionsByProject: Record<string, readonly ProjectSection[]> = {},
): TaskSummary[] {
  return tasks.filter((task) => {
    if (task.deletedAt) return false;
    if (task.assigneeId !== viewerId) return false;
    const done = task.completedAt
      ? true
      : sectionsByProject[task.projectId]
        ? isTaskDone(task, sectionsByProject[task.projectId])
        : false;
    if (status === "open" && done) return false;
    if (status === "completed" && !done) return false;
    return true;
  });
}

export function checklistProgress(
  items: readonly { done: boolean }[] | undefined,
  fallback?: { total?: number; done?: number },
): { done: number; total: number; percent: number } {
  const total = items ? items.length : fallback?.total ?? 0;
  const done = items ? items.filter((i) => i.done).length : fallback?.done ?? 0;
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
}

export function labelToneClass(tone: Label["tone"]): string {
  switch (tone) {
    case "accent":
      return "pm-label-accent";
    case "success":
      return "pm-label-success";
    case "warning":
      return "pm-label-warning";
    case "danger":
      return "pm-label-danger";
    default:
      return "pm-label-neutral";
  }
}

export function labelByIdMap(labels: readonly Label[]): Map<string, Label> {
  return new Map(labels.map((l) => [l.id, l]));
}

export function taskLabels(task: Pick<TaskSummary, "labels" | "labelIds">, byId: ReadonlyMap<string, Label>): Label[] {
  if (task.labels && task.labels.length > 0) return task.labels;
  return (task.labelIds ?? []).map((id) => byId.get(id)).filter((l): l is Label => !!l);
}

/* ---------------- url query <-> filter ---------------- */

export interface ProjectQueryState {
  view: "board" | "list" | "activity";
  taskId?: string;
  filter: TaskFilter;
  sort: TaskSort;
}

export function parseProjectQuery(search: string): ProjectQueryState {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const viewParam = params.get("view");
  const view = viewParam === "list" ? "list" : viewParam === "activity" ? "activity" : "board";
  const priorities = (params.get("priority") ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter((p): p is TaskPriority => ["none", "low", "medium", "high", "urgent"].includes(p));
  const labels = (params.get("label") ?? "").split(",").map((l) => l.trim()).filter(Boolean);
  const dueParam = params.get("due");
  const due: DueWindow = ["overdue", "today", "week", "month", "none"].includes(dueParam ?? "")
    ? (dueParam as DueWindow)
    : "any";
  const kindParam = params.get("kind");
  const sectionKind: SectionKind | "any" = ["todo", "in_progress", "done"].includes(kindParam ?? "")
    ? (kindParam as SectionKind)
    : "any";
  const statusParam = params.get("status");
  const status: StatusFilter = statusParam === "all" ? "all" : statusParam === "completed" ? "completed" : "open";
  const sortParam = params.get("sort");
  const sort: TaskSort = ["board", "due", "priority", "updated"].includes(sortParam ?? "")
    ? (sortParam as TaskSort)
    : "board";
  return {
    view,
    taskId: params.get("task") ?? undefined,
    filter: {
      query: params.get("q") ?? "",
      assignee: params.get("assignee") ?? "any",
      labelIds: labels,
      priorities,
      sectionKind,
      due,
      status,
    },
    sort,
  };
}

export function encodeProjectQuery(state: ProjectQueryState): string {
  const params = new URLSearchParams();
  if (state.view !== "board") params.set("view", state.view);
  if (state.taskId) params.set("task", state.taskId);
  if (state.filter.query.trim()) params.set("q", state.filter.query.trim());
  if (state.filter.assignee !== "any") params.set("assignee", state.filter.assignee);
  if (state.filter.labelIds.length > 0) params.set("label", state.filter.labelIds.join(","));
  if (state.filter.priorities.length > 0) params.set("priority", state.filter.priorities.join(","));
  if (state.filter.sectionKind !== "any") params.set("kind", state.filter.sectionKind);
  if (state.filter.due !== "any") params.set("due", state.filter.due);
  if (state.filter.status !== "open") params.set("status", state.filter.status);
  if (state.sort !== "board") params.set("sort", state.sort);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/* ---------------- notifications ---------------- */

export function groupNotificationsByDay(
  notifications: readonly Notification[],
  today: string = localDateIso(),
): { day: string; label: string; items: Notification[] }[] {
  const groups: { day: string; label: string; items: Notification[] }[] = [];
  const sorted = [...notifications].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  );
  const index = new Map<string, number>();
  const yesterday = addDaysIso(today, -1);
  for (const item of sorted) {
    const day = item.createdAt.slice(0, 10);
    let at = index.get(day);
    if (at === undefined) {
      at = groups.length;
      index.set(day, at);
      groups.push({ day, label: day === today ? "Today" : day === yesterday ? "Yesterday" : day, items: [] });
    }
    groups[at].items.push(item);
  }
  return groups;
}

export function unreadCount(notifications: readonly Notification[]): number {
  return notifications.filter((n) => !n.readAt).length;
}

export function unreadByProject(notifications: readonly Notification[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const n of notifications) {
    if (n.readAt) continue;
    out[n.projectId] = (out[n.projectId] ?? 0) + 1;
  }
  return out;
}

export function notificationSummaryLine(n: Notification): string {
  const actor = n.actorName || "Someone";
  switch (n.kind) {
    case "assigned":
      return `${actor} assigned you a task`;
    case "mentioned":
      return `${actor} mentioned you`;
    case "commented":
      return `${actor} commented`;
    case "completed":
      return `${actor} completed a task`;
    case "project_access":
      return `${actor} changed your project access`;
    default:
      return `${actor} updated a project`;
  }
}

/** Absolute project path used across router links. */
export function projectPath(projectId: string, opts: { taskId?: string; activity?: boolean; query?: string } = {}): string {
  const base = `/projects/${encodeURIComponent(projectId)}/`;
  if (opts.query) return `${base}${opts.query.startsWith("?") ? opts.query : `?${opts.query}`}`;
  if (opts.taskId) return `${base}?task=${encodeURIComponent(opts.taskId)}`;
  if (opts.activity) return `${base}?activity=1`;
  return base;
}

/** Project home card sorting: active first, most recently updated first. */
export function sortProjectsForHome<T extends { status: string; updatedAt: string; createdAt?: string }>(
  projects: readonly T[],
): T[] {
  return [...projects].sort((a, b) => {
    const sa = a.status === "archived" ? 1 : 0;
    const sb = b.status === "archived" ? 1 : 0;
    if (sa !== sb) return sa - sb;
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
  });
}

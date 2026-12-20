/* Pure UI mapping/helpers for Project Management views. No Qwik/DOM imports
 * beyond optional guarded storage access, so views stay portable. */
import type {
  Label,
  LabelTone,
  Project,
  ProjectError,
  ProjectSection,
  SectionKind,
  Task,
  TaskPriority,
} from "../../core/projects/types.ts";
import { formatDueLabel, labelToneClass, localDateIso } from "../../core/projects/selectors.ts";
import { formatTaskKey } from "../../core/projects/version.ts";

export type ProjectViewMode = "board" | "list" | "timeline";
export type RailSection = "all" | "my" | "activity";

export const LAST_PROJECT_KEY = "chat.projects.last";
export const VIEW_STORAGE_PREFIX = "chat.projects.view.";
export const DENSITY_STORAGE_KEY = "chat.projects.density";

export interface SectionKindMeta {
  label: string;
  dotClass: string;
  badgeClass: string;
  textClass: string;
}

export function sectionKindMeta(kind: SectionKind | undefined): SectionKindMeta {
  switch (kind) {
    case "in_progress":
      return {
        label: "In progress",
        dotClass: "bg-[var(--accent)]",
        badgeClass: "bg-[var(--accent-soft)] text-[var(--accent-text)]",
        textClass: "text-[var(--accent-text)]",
      };
    case "done":
      return {
        label: "Done",
        dotClass: "bg-[var(--success)]",
        badgeClass: "bg-[var(--success-soft)] text-[var(--text-primary)]",
        textClass: "text-[var(--text-primary)]",
      };
    case "todo":
      return {
        label: "To do",
        dotClass: "bg-[var(--text-secondary)]",
        badgeClass: "bg-[var(--surface-2)] text-[var(--text-secondary)]",
        textClass: "text-[var(--text-secondary)]",
      };
    default:
      return {
        label: "Unspecified",
        dotClass: "bg-[var(--text-tertiary)]",
        badgeClass: "bg-[var(--surface-2)] text-[var(--text-tertiary)]",
        textClass: "text-[var(--text-tertiary)]",
      };
  }
}

export interface PriorityMeta {
  label: string;
  glyph: "dash" | "down" | "equal" | "up" | "alert";
  badgeClass: string;
  glyphClass: string;
  labelClass: string;
}

export function priorityMeta(priority: TaskPriority | undefined): PriorityMeta {
  switch (priority) {
    case "low":
      return {
        label: "Low",
        glyph: "down",
        badgeClass: "bg-[var(--surface-2)]",
        glyphClass: "text-[var(--text-secondary)]",
        labelClass: "text-[var(--text-secondary)]",
      };
    case "medium":
      return {
        label: "Medium",
        glyph: "equal",
        badgeClass: "bg-[var(--accent-soft)]",
        glyphClass: "text-[var(--accent-text)]",
        labelClass: "text-[var(--accent-text)]",
      };
    case "high":
      return {
        label: "High",
        glyph: "up",
        badgeClass: "bg-[var(--warning-soft)]",
        glyphClass: "text-[var(--warning)]",
        labelClass: "text-[var(--text-primary)]",
      };
    case "urgent":
      return {
        label: "Urgent",
        glyph: "alert",
        badgeClass: "bg-[var(--danger-soft)]",
        glyphClass: "text-[var(--danger)]",
        labelClass: "text-[var(--text-primary)]",
      };
    default:
      return {
        label: "No priority",
        glyph: "dash",
        badgeClass: "",
        glyphClass: "text-[var(--text-tertiary)]",
        labelClass: "text-[var(--text-tertiary)]",
      };
  }
}

export const PRIORITY_OPTIONS: readonly TaskPriority[] = ["none", "low", "medium", "high", "urgent"];

export function nextPriority(priority: TaskPriority): TaskPriority {
  const index = PRIORITY_OPTIONS.indexOf(priority);
  return PRIORITY_OPTIONS[(index + 1) % PRIORITY_OPTIONS.length] ?? "none";
}

export function labelChipClass(tone: LabelTone | undefined): string {
  return labelToneClass(tone ?? "neutral");
}

export function labelDotClass(tone: LabelTone | undefined): string {
  switch (tone) {
    case "accent":
      return "bg-[var(--accent)]";
    case "success":
      return "bg-[var(--success)]";
    case "warning":
      return "bg-[var(--warning)]";
    case "danger":
      return "bg-[var(--danger)]";
    default:
      return "bg-[var(--text-tertiary)]";
  }
}

export const LABEL_TONE_OPTIONS: readonly LabelTone[] = [
  "neutral",
  "accent",
  "success",
  "warning",
  "danger",
];

export function roleLabel(role: string | null | undefined): string {
  switch (role) {
    case "lead":
      return "Lead";
    case "editor":
      return "Editor";
    case "viewer":
      return "Viewer";
    default:
      return "No access";
  }
}

export function visibilityLabel(project: Pick<Project, "visibility">): string {
  return project.visibility === "private" ? "Private" : "Workspace";
}

export function taskKey(task: Pick<Task, "taskRef" | "number">, projectKey?: string): string {
  if (task.taskRef) return task.taskRef;
  if (projectKey) return formatTaskKey(projectKey, task.number);
  return `#${task.number}`;
}

export function taskDisplayTitle(task: Pick<Task, "taskRef" | "number" | "title">, projectKey?: string): string {
  return `${taskKey(task, projectKey)} ${task.title}`;
}

export function formatRelativeTime(iso: string | undefined, nowMs: number = Date.now()): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const diff = Math.max(0, nowMs - then);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return iso.slice(0, 10);
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function utf8Bytes(value: string): number {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(value).length;
  return unescape(encodeURIComponent(value)).length;
}

export function dueLabel(dueDate: string | null | undefined, today: string = localDateIso()): string {
  return formatDueLabel(dueDate, today);
}

/** Calm, actionable copy for project/task/policy errors (no existence leaks). */
export function errorCopy(error: Pick<ProjectError, "reason" | "message"> | null | undefined): string {
  if (!error) return "";
  switch (error.reason) {
    case "project_not_found":
    case "project_permission_denied":
    case "forbidden":
    case "unauthenticated":
      return "This project isn't available. It may be private or removed.";
    case "task_not_found":
      return "Task unavailable.";
    case "version_conflict":
    case "conflict":
    case "anchor_conflict":
      return "Someone else changed this first. Latest version loaded.";
    case "offline":
    case "unavailable":
      return "Couldn't reach the server. Check your connection and try again.";
    case "rate_limited":
      return "Too many requests. Try again shortly.";
    case "invalid_project_key":
    case "duplicate_project_key":
      return "That key is already used in this workspace or is invalid.";
    default:
      return error.message || "Something went wrong. Try again.";
  }
}

export function isUnavailableError(error: Pick<ProjectError, "reason" | "code"> | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "permission_denied" || error.code === "not_found") return true;
  return (
    error.reason === "project_not_found" ||
    error.reason === "project_permission_denied" ||
    error.reason === "forbidden" ||
    error.reason === "unauthenticated"
  );
}

/* ---------------- filter chips ---------------- */

export interface ActiveFilterChip {
  key: string;
  label: string;
  patch: Record<string, unknown>;
}

export function activeFilterChips(
  filter: {
    query: string;
    assignee: string;
    labelIds: readonly string[];
    priorities: readonly TaskPriority[];
    sectionKind: SectionKind | "any";
    due: string;
    status: string;
  },
  labels: readonly Label[],
  viewer: { id: string; name: string },
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  if (filter.query.trim()) {
    chips.push({ key: "query", label: `Search: ${filter.query.trim()}`, patch: { query: "" } });
  }
  if (filter.assignee !== "any") {
    const label =
      filter.assignee === "me"
        ? `${viewer.name} (me)`
        : filter.assignee === "unassigned"
          ? "Unassigned"
          : filter.assignee;
    chips.push({ key: "assignee", label: `Assignee: ${label}`, patch: { assignee: "any" } });
  }
  for (const labelId of filter.labelIds) {
    const label = labels.find((l) => l.id === labelId);
    chips.push({
      key: `label:${labelId}`,
      label: `Label: ${label?.name ?? labelId}`,
      patch: { labelIds: filter.labelIds.filter((id) => id !== labelId) },
    });
  }
  for (const priority of filter.priorities) {
    chips.push({
      key: `priority:${priority}`,
      label: `Priority: ${priorityMeta(priority).label}`,
      patch: { priorities: filter.priorities.filter((p) => p !== priority) },
    });
  }
  if (filter.sectionKind !== "any") {
    chips.push({
      key: "sectionKind",
      label: `Section: ${sectionKindMeta(filter.sectionKind).label}`,
      patch: { sectionKind: "any" },
    });
  }
  if (filter.due !== "any") {
    chips.push({ key: "due", label: `Due: ${filter.due}`, patch: { due: "any" } });
  }
  if (filter.status !== "open") {
    chips.push({ key: "status", label: `Status: ${filter.status}`, patch: { status: "open" } });
  }
  return chips;
}

/* ---------------- view persistence / last project ---------------- */

export function normalizeViewMode(raw: string | null | undefined, fallback: ProjectViewMode = "board"): ProjectViewMode {
  return raw === "board" || raw === "list" || raw === "timeline" ? raw : fallback;
}

export function defaultViewForViewport(width: number): ProjectViewMode {
  return width <= 767 ? "list" : "board";
}

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readLastProjectId(storage: Storage | null = safeStorage()): string | null {
  if (!storage) return null;
  try {
    const value = storage.getItem(LAST_PROJECT_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function writeLastProjectId(projectId: string, storage: Storage | null = safeStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(LAST_PROJECT_KEY, projectId);
  } catch {
    /* ignore quota/private-mode failures */
  }
}

export function readStoredView(projectId: string, storage: Storage | null = safeStorage()): ProjectViewMode | null {
  if (!storage || !projectId) return null;
  try {
    const raw = storage.getItem(`${VIEW_STORAGE_PREFIX}${projectId}`);
    return raw === "board" || raw === "list" || raw === "timeline" ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredView(projectId: string, view: ProjectViewMode, storage: Storage | null = safeStorage()): void {
  if (!storage || !projectId) return;
  try {
    storage.setItem(`${VIEW_STORAGE_PREFIX}${projectId}`, view);
  } catch {
    /* ignore */
  }
}

export interface ProjectHomeCard {
  id: string;
  key: string;
  name: string;
  visibility: "workspace" | "private";
  openTaskCount: number;
  leadId: string;
  status: string;
  updatedAt: string;
  href: string;
}

export function projectHomeCards(projects: readonly Project[]): ProjectHomeCard[] {
  return projects
    .filter((p) => !p.deletedAt)
    .map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
      visibility: p.visibility,
      openTaskCount: p.openTaskCount ?? 0,
      leadId: p.leadId,
      status: p.status,
      updatedAt: p.updatedAt,
      href: `/projects/${encodeURIComponent(p.id)}/`,
    }));
}

/** Drop duplicate entities (by id) while preserving first-seen order. */
export function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** Next task id order after a move, used by keyboard move mode. */
export function sectionTasks(
  sections: readonly ProjectSection[],
  tasks: readonly Task[],
  sectionId: string,
): Task[] {
  return tasks
    .filter((t) => t.sectionId === sectionId && !t.deletedAt)
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
}

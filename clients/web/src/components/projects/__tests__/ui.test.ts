/* Pure UI mapping/state helpers for project views (Node, no Qwik/DOM). */
import assert from "node:assert/strict";
import test from "node:test";
import {
  activeFilterChips,
  dedupeById,
  defaultViewForViewport,
  errorCopy,
  formatBytes,
  formatRelativeTime,
  isUnavailableError,
  labelChipClass,
  nextPriority,
  normalizeViewMode,
  priorityMeta,
  projectHomeCards,
  readLastProjectId,
  readStoredView,
  roleLabel,
  sectionKindMeta,
  taskDisplayTitle,
  taskKey,
  utf8Bytes,
  visibilityLabel,
  writeLastProjectId,
  writeStoredView,
} from "../ui.ts";
import {
  LAST_PROJECT_KEY,
  VIEW_STORAGE_PREFIX,
} from "../ui.ts";
import { DEFAULT_TASK_FILTER } from "../../../core/projects/selectors.ts";
import type { Label, Project, ProjectSection } from "../../../core/projects/types.ts";

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

test("section kind meta maps tokens for each kind", () => {
  assert.equal(sectionKindMeta("todo").label, "To do");
  assert.equal(sectionKindMeta("in_progress").label, "In progress");
  assert.match(sectionKindMeta("in_progress").badgeClass, /accent-soft/);
  assert.match(sectionKindMeta("done").badgeClass, /success-soft/);
  assert.match(sectionKindMeta("todo").dotClass, /text-secondary/);
  assert.equal(sectionKindMeta(undefined).label, "Unspecified");
});

test("priority meta + cycle order follow design tokens", () => {
  assert.equal(priorityMeta("none").label, "No priority");
  assert.equal(priorityMeta("urgent").glyph, "alert");
  assert.match(priorityMeta("high").badgeClass, /warning-soft/);
  assert.match(priorityMeta("urgent").badgeClass, /danger-soft/);
  assert.equal(nextPriority("none"), "low");
  assert.equal(nextPriority("urgent"), "none");
  assert.equal(nextPriority("high"), "urgent");
});

test("label chip classes and roles", () => {
  assert.equal(labelChipClass("accent"), "pm-label-accent");
  assert.equal(labelChipClass("danger"), "pm-label-danger");
  assert.equal(labelChipClass(undefined), "pm-label-neutral");
  assert.equal(roleLabel("lead"), "Lead");
  assert.equal(roleLabel("viewer"), "Viewer");
  assert.equal(roleLabel(null), "No access");
});

test("task keys prefer taskRef then project key", () => {
  assert.equal(taskKey({ taskRef: "WEB-12", number: 12 }), "WEB-12");
  assert.equal(taskKey({ number: 12 }, "WEB"), "WEB-12");
  assert.equal(taskKey({ number: 12 }), "#12");
  assert.equal(
    taskDisplayTitle({ taskRef: "WEB-12", number: 12, title: "Fix nav" }, "WEB"),
    "WEB-12 Fix nav",
  );
});

test("relative time, dates and bytes format deterministically", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  assert.equal(formatRelativeTime("2026-12-19T11:59:45Z", now), "just now");
  assert.equal(formatRelativeTime("2026-12-19T11:55:00Z", now), "5m ago");
  assert.equal(formatRelativeTime("2026-12-19T09:00:00Z", now), "3h ago");
  assert.equal(formatRelativeTime("2026-12-16T12:00:00Z", now), "3d ago");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(2 * 1024 * 1024), "2.0 MB");
  assert.equal(utf8Bytes("héllo"), 6);
});

test("error copy keeps calm uniform unavailable message", () => {
  assert.match(errorCopy({ reason: "project_not_found", message: "nope" }), /isn't available/);
  assert.match(errorCopy({ reason: "project_permission_denied", message: "nope" }), /isn't available/);
  assert.equal(errorCopy({ reason: "task_not_found", message: "x" }), "Task unavailable.");
  assert.match(errorCopy({ reason: "version_conflict", message: "x" }), /changed this first/);
  assert.equal(isUnavailableError({ reason: "project_not_found", code: "not_found" }), true);
  assert.equal(isUnavailableError({ reason: "invalid_project_name", code: "invalid_argument" }), false);
});

test("active filter chips describe filters and patch correctly", () => {
  const labels: Label[] = [
    {
      id: "l1",
      projectId: "p1",
      name: "Bug",
      tone: "danger",
      version: 1,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
  ];
  const chips = activeFilterChips(
    {
      ...DEFAULT_TASK_FILTER,
      query: " nav ",
      assignee: "me",
      labelIds: ["l1", "missing"],
      priorities: ["high"],
      sectionKind: "in_progress",
      due: "week",
      status: "all",
    },
    labels,
    { id: "alex", name: "Alex" },
  );
  const keys = chips.map((c) => c.key);
  assert.deepEqual(keys, [
    "query",
    "assignee",
    "label:l1",
    "label:missing",
    "priority:high",
    "sectionKind",
    "due",
    "status",
  ]);
  assert.equal(chips.find((c) => c.key === "query")?.label, "Search: nav");
  assert.equal(chips.find((c) => c.key === "assignee")?.label, "Assignee: Alex (me)");
  assert.equal(chips.find((c) => c.key === "label:l1")?.label, "Label: Bug");
  assert.deepEqual(chips.find((c) => c.key === "label:l1")?.patch, { labelIds: ["missing"] });
  assert.equal(chips.find((c) => c.key === "priority:high")?.label, "Priority: High");
  assert.deepEqual(chips.find((c) => c.key === "priority:high")?.patch, { priorities: [] });

  assert.deepEqual(activeFilterChips(DEFAULT_TASK_FILTER, labels, { id: "alex", name: "Alex" }), []);
});

test("view + last project persistence helpers validate stored values", () => {
  const storage = fakeStorage();
  assert.equal(normalizeViewMode("list"), "list");
  assert.equal(normalizeViewMode("timeline"), "timeline");
  assert.equal(normalizeViewMode("bogus"), "board");
  assert.equal(normalizeViewMode(null, "list"), "list");
  assert.equal(defaultViewForViewport(390), "list");
  assert.equal(defaultViewForViewport(1024), "board");

  assert.equal(readLastProjectId(storage), null);
  writeLastProjectId("prj_web", storage);
  assert.equal(storage.getItem(LAST_PROJECT_KEY), "prj_web");
  assert.equal(readLastProjectId(storage), "prj_web");

  assert.equal(readStoredView("prj_web", storage), null);
  writeStoredView("prj_web", "timeline", storage);
  assert.equal(storage.getItem(`${VIEW_STORAGE_PREFIX}prj_web`), "timeline");
  assert.equal(readStoredView("prj_web", storage), "timeline");
  storage.setItem(`${VIEW_STORAGE_PREFIX}prj_web`, "bogus");
  assert.equal(readStoredView("prj_web", storage), null);
});

test("project home cards map project metadata and skip deleted", () => {
  const base: Project = {
    id: "prj_web",
    workspaceId: "chat",
    key: "WEB",
    name: "Website Refresh",
    descriptionMarkdown: "",
    visibility: "private",
    leadId: "alex",
    status: "active",
    version: 3,
    createdBy: "alex",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-18T00:00:00Z",
    activitySeq: 9,
    openTaskCount: 4,
  };
  const cards = projectHomeCards([
    base,
    { ...base, id: "prj_del", deletedAt: "2026-12-02T00:00:00Z" },
  ]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].href, "/projects/prj_web/");
  assert.equal(cards[0].openTaskCount, 4);
  assert.equal(cards[0].visibility, "private");
  assert.equal(visibilityLabel(base), "Private");
  assert.equal(visibilityLabel({ visibility: "workspace" }), "Workspace");
});

test("sections helper keeps sections typed with kinds", () => {
  const sections: ProjectSection[] = [
    {
      id: "s1",
      projectId: "p1",
      name: "To do",
      kind: "todo",
      rank: "a",
      version: 1,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
  ];
  assert.equal(sectionKindMeta(sections[0].kind).label, "To do");
  const deduped = dedupeById([...sections, { ...sections[0], name: "Duplicate" }]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].name, "To do");
});

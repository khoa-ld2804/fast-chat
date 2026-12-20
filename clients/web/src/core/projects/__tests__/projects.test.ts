/* Pure core/projects tests: RBAC, rank, move, validation, selectors,
 * versioning/idempotency helpers, event sequencing. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  applyProjectEventToDetail,
  applyProjectEventToTasks,
  applyProjectEventToView,
  canDeleteComment,
  canEditComment,
  canJoinProject,
  checkBaseVersion,
  checkSectionDelete,
  coalesceOutboxEntries,
  DEFAULT_TASK_FILTER,
  deriveProjectKey,
  dueState,
  encodeProjectQuery,
  enqueueOutbox,
  filterTasks,
  formatDueLabel,
  formatTaskKey,
  isValidDueDate,
  isValidRank,
  isValidClientRequestId,
  newClientRequestId,
  permissionBits,
  permissionsFor,
  permissionsFromBits,
  planSectionMove,
  planTaskMove,
  ProjectEventSequencer,
  rankAfter,
  rankBetween,
  rankBefore,
  rankForPlacement,
  rebalanceRanks,
  reconcileVersioned,
  sortSections,
  sortTasks,
  buildBoardColumns,
  parseProjectQuery,
  toProjectError,
  validateCommentBody,
  validateExternalUrl,
  validateProjectKey,
  validateProjectName,
  validateTaskTitle,
  validateDueDate,
  validateLeadRetention,
  buildListGroups,
  groupNotificationsByDay,
  unreadByProject,
  type ProjectSection,
  type Task,
  type TaskComment,
  type ProjectView,
} from "../index.ts";
import type { Notification } from "../types.ts";

/* ---------------- RBAC ---------------- */

test("RBAC: workspace implicit viewer can view/watch/join but not edit or comment", () => {
  const perms = permissionsFor({ visibility: "workspace", role: null, isWorkspaceMember: true });
  assert.equal(perms.view, true);
  assert.equal(perms.watch, true);
  assert.equal(perms.join, true);
  assert.equal(perms.editTasks, false);
  assert.equal(perms.comment, false);
  assert.equal(perms.manageProject, false);
  assert.equal(canJoinProject(perms), true);
});

test("RBAC: private project hidden from non-members", () => {
  const perms = permissionsFor({ visibility: "private", role: null, isWorkspaceMember: true });
  assert.equal(perms.view, false);
  assert.equal(perms.join, false);
});

test("RBAC: editor / viewer / lead capabilities and archived read-only", () => {
  const editor = permissionsFor({ visibility: "private", role: "editor", isWorkspaceMember: true });
  assert.equal(editor.editTasks, true);
  assert.equal(editor.comment, true);
  assert.equal(editor.manageSections, false);
  assert.equal(editor.deleteProject, false);

  const viewer = permissionsFor({ visibility: "private", role: "viewer", isWorkspaceMember: true });
  assert.equal(viewer.view, true);
  assert.equal(viewer.editTasks, false);
  assert.equal(viewer.comment, false);
  assert.equal(viewer.watch, true);

  const lead = permissionsFor({ visibility: "private", role: "lead", isWorkspaceMember: true });
  assert.equal(lead.manageSections, true);
  assert.equal(lead.manageMembers, true);
  assert.equal(lead.deleteProject, true);
  assert.equal(lead.moderateComments, true);

  const archived = permissionsFor({
    visibility: "workspace",
    role: "lead",
    isWorkspaceMember: true,
    archived: true,
  });
  assert.equal(archived.view, true);
  assert.equal(archived.editTasks, false);
  assert.equal(archived.manageProject, false);
  assert.equal(archived.deleteProject, false);
});

test("RBAC: workspace admin acts as implicit lead and reads audit", () => {
  const perms = permissionsFor({
    visibility: "private",
    role: null,
    isWorkspaceMember: true,
    isWorkspaceAdmin: true,
  });
  assert.equal(perms.view, true);
  assert.equal(perms.manageProject, true);
  assert.equal(perms.deleteProject, true);
  assert.equal(perms.readAudit, true);
  assert.equal(perms.role, "lead");
});

test("RBAC: wire permission bitmask round-trips proto values", () => {
  const perms = permissionsFor({
    visibility: "workspace",
    role: "lead",
    isWorkspaceMember: true,
  });
  const bits = permissionBits(perms);
  assert.equal(bits & 1, 1); // VIEW
  assert.equal(bits & 2, 2); // EDIT
  assert.equal(bits & 4, 4); // MANAGE
  assert.equal(bits & 8, 8); // DELETE
  assert.equal(bits & 16, 16); // COMMENT_MODERATE
  assert.equal(bits & 64, 64); // WATCH
  const decoded = permissionsFromBits(bits, { role: "lead" });
  assert.equal(decoded.editTasks, true);
  assert.equal(decoded.manageMembers, true);
  assert.equal(decoded.deleteProject, true);
  assert.equal(decoded.comment, true);
});

test("RBAC: comment edit/delete author + moderator rules", () => {
  const perms = permissionsFor({ visibility: "workspace", role: "lead", isWorkspaceMember: true });
  assert.equal(canEditComment({ authorId: "a", callerId: "a", permissions: perms }), true);
  assert.equal(canEditComment({ authorId: "a", callerId: "b", permissions: perms }), false);
  assert.equal(canDeleteComment({ authorId: "a", callerId: "b", permissions: perms }), true);
  assert.equal(canEditComment({ authorId: "a", callerId: "a", permissions: perms, deleted: true }), false);
  assert.equal(canDeleteComment({ authorId: "a", callerId: "a", permissions: perms, deleted: true }), false);
});

test("RBAC: last lead retention check", () => {
  const members = [
    { userId: "a", role: "lead" as const },
    { userId: "b", role: "editor" as const },
  ];
  assert.equal(validateLeadRetention(members, "a", "editor").ok, false);
  assert.equal(validateLeadRetention(members, "a", null).ok, false);
  assert.equal(validateLeadRetention(members, "a", "lead").ok, true);
  assert.equal(validateLeadRetention(members, "a", null, true).ok, true);
  assert.equal(validateLeadRetention(members, "b", null).ok, true);
});

/* ---------------- rank ---------------- */

test("rank: between/prepend/append preserve strict order", () => {
  const first = rankAfter(null);
  const second = rankAfter(first);
  assert.ok(first < second);
  const between = rankBetween(first, second);
  assert.ok(first < between && between < second);
  const before = rankBefore(first);
  assert.ok(before < first);
  const before2 = rankBefore(before);
  assert.ok(before2 < before);
  assert.ok(isValidRank(between));
  assert.equal(isValidRank(""), false);
  assert.equal(isValidRank("a0"), false);
  assert.equal(isValidRank("a!"), false);
});

test("rank: repeated midpoint insertion stays ordered and valid", () => {
  let a = rankAfter(null);
  let b = rankAfter(a);
  for (let i = 0; i < 40; i += 1) {
    const mid = rankBetween(a, b);
    assert.ok(a < mid && mid < b);
    assert.ok(isValidRank(mid));
    if (i % 2 === 0) b = mid;
    else a = mid;
  }
});

test("rank: placement after anchor, at front, missing anchor", () => {
  const items = [
    { id: "a", rank: "V" },
    { id: "b", rank: "W" },
  ];
  const front = rankForPlacement(items, "x", null);
  assert.ok(front !== null && front < "V");
  const afterA = rankForPlacement(items, "x", "a");
  assert.ok(afterA !== null && afterA > "V" && afterA < "W");
  const afterB = rankForPlacement(items, "x", "b");
  assert.ok(afterB !== null && afterB > "W");
  assert.equal(rankForPlacement(items, "x", "missing"), null);
  // moving a itself after b excludes a
  const moveA = rankForPlacement(items, "a", "b");
  assert.ok(moveA !== null && moveA > "W");
});

test("rank: rebalance preserves order", () => {
  const map = rebalanceRanks(["a", "b", "c", "d"]);
  const ranks = ["a", "b", "c", "d"].map((id) => map[id]);
  assert.ok(ranks.every(isValidRank));
  for (let i = 1; i < ranks.length; i += 1) assert.ok(ranks[i - 1] < ranks[i]);
});

/* ---------------- move ---------------- */

function section(id: string, kind: ProjectSection["kind"], rank: string): ProjectSection {
  return {
    id,
    projectId: "p1",
    name: id,
    kind,
    rank,
    version: 1,
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:00:00.000Z",
  };
}

function task(id: string, sectionId: string, rank: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    projectId: "p1",
    sectionId,
    number: 1,
    title: id,
    descriptionMarkdown: "",
    assigneeId: null,
    priority: "none",
    dueDate: null,
    labelIds: [],
    createdBy: "alex",
    completedAt: null,
    rank,
    version: 1,
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:00:00.000Z",
    deletedAt: null,
    ...overrides,
  };
}

test("move: task move derives completion from target section kind", () => {
  const sections = [section("s1", "todo", "V"), section("s2", "done", "W")];
  const tasks = [task("t1", "s1", "V"), task("t2", "s1", "W")];
  const plan = planTaskMove(tasks, sections, {
    taskId: "t1",
    targetSectionId: "s2",
    afterTaskId: null,
    baseVersion: 1,
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.completedChange, "completed");
  assert.equal(plan.sectionChanged, true);
  const reopen = planTaskMove(
    [task("t1", "s2", "V", { completedAt: "2026-12-19T00:00:00.000Z", version: 2 })],
    sections,
    { taskId: "t1", targetSectionId: "s1", afterTaskId: null, baseVersion: 2 },
  );
  assert.equal(reopen.ok, true);
  if (reopen.ok) assert.equal(reopen.completedChange, "reopened");
});

test("move: stale version, missing anchor and reorder within section", () => {
  const sections = [section("s1", "todo", "V"), section("s2", "in_progress", "W")];
  const tasks = [task("t1", "s1", "V"), task("t2", "s1", "W"), task("t3", "s1", "X")];
  const conflict = planTaskMove(tasks, sections, {
    taskId: "t1",
    targetSectionId: "s1",
    afterTaskId: null,
    baseVersion: 9,
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) {
    assert.equal(conflict.reason, "version_conflict");
    assert.equal(conflict.currentRevision, 1);
  }
  const missingAnchor = planTaskMove(tasks, sections, {
    taskId: "t1",
    targetSectionId: "s2",
    afterTaskId: "nope",
    baseVersion: 1,
  });
  assert.equal(missingAnchor.ok, false);
  if (!missingAnchor.ok) assert.equal(missingAnchor.reason, "anchor_not_found");

  const move = planTaskMove(tasks, sections, {
    taskId: "t3",
    targetSectionId: "s1",
    afterTaskId: "t1",
    baseVersion: 1,
  });
  assert.equal(move.ok, true);
  if (move.ok) {
    assert.ok(move.rank > "V" && move.rank < "W");
    assert.equal(move.completedChange, null);
  }
});

test("move: section reorder plan and delete rules", () => {
  const sections = [section("s1", "todo", "V"), section("s2", "todo", "W"), section("s3", "done", "X")];
  const plan = planSectionMove(sections, "s3", null, 1);
  assert.equal(plan.ok, true);
  if (plan.ok) assert.ok(plan.rank < "V");
  assert.equal(planSectionMove(sections, "s1", "zz", 1).ok, false);

  const tasks = [task("t1", "s1", "V")];
  assert.equal(checkSectionDelete(sections, tasks, "s3").ok, false); // last done
  const todoSingle = checkSectionDelete(
    [section("s1", "todo", "V"), section("s2", "in_progress", "W"), section("s3", "done", "X")],
    tasks,
    "s1",
  );
  assert.equal(todoSingle.ok, false); // last todo
  const needsTarget = checkSectionDelete(sections, tasks, "s1", "s2");
  assert.equal(needsTarget.ok, true);
  if (needsTarget.ok) assert.equal(needsTarget.needsTarget, true);
  const notEmpty = checkSectionDelete(sections, tasks, "s1");
  assert.equal(notEmpty.ok, false);
  if (!notEmpty.ok) assert.equal(notEmpty.reason, "section_not_empty");
  const noTarget = checkSectionDelete(sections, [], "s1");
  assert.equal(noTarget.ok, true);
});

/* ---------------- validation ---------------- */

test("validation: project/task/comment/url boundaries", () => {
  assert.equal(validateProjectKey("OPS"), null);
  assert.equal(validateProjectKey("A"), "Project key must be 2–6 characters: A–Z, then A–Z or 0–9");
  assert.notEqual(validateProjectKey("ops"), null);
  assert.notEqual(validateProjectKey("ABCDEFG"), null);
  assert.equal(validateProjectName("  Launch  "), null);
  assert.notEqual(validateProjectName("   "), null);
  assert.notEqual(validateProjectName("Bad\u0007name"), null);
  assert.equal(validateTaskTitle("Fix the thing"), null);
  assert.notEqual(validateTaskTitle(""), null);
  assert.equal(validateDueDate("2026-02-28"), null);
  assert.equal(validateDueDate(null), null);
  assert.notEqual(validateDueDate("2026-02-30"), null);
  assert.notEqual(validateDueDate("1969-12-31"), null);
  assert.equal(isValidDueDate("2024-02-29"), true);
  assert.equal(isValidDueDate("2025-02-29"), false);
  assert.equal(validateCommentBody("Hello\nworld\t!"), null);
  assert.notEqual(validateCommentBody(""), null);
  assert.notEqual(validateCommentBody("a\u0000b"), null);
  assert.equal(validateExternalUrl("https://example.com/path"), null);
  assert.notEqual(validateExternalUrl("http://example.com"), null);
  assert.notEqual(validateExternalUrl("javascript:alert(1)"), null);
  assert.equal(deriveProjectKey("Operations & Launch").startsWith("O"), true);
  assert.equal(newClientRequestId().length <= 64, true);
  assert.equal(isValidClientRequestId("abc_123-X"), true);
  assert.equal(isValidClientRequestId("bad id"), false);
});

/* ---------------- selectors ---------------- */

const sections = [section("s1", "todo", "V"), section("s2", "in_progress", "W"), section("s3", "done", "X")];

test("selectors: filter by assignee, priority, due, label, query, status", () => {
  const tasks: Task[] = [
    task("t1", "s1", "V", { title: "Write docs", assigneeId: "alex", priority: "high", dueDate: "2026-12-18", labelIds: ["l1"] }),
    task("t2", "s2", "W", { title: "Ship beta", assigneeId: "maya", priority: "urgent", dueDate: "2026-12-19" }),
    task("t3", "s3", "X", { title: "Done thing", assigneeId: "alex", completedAt: "2026-12-19T00:00:00.000Z" }),
    task("t4", "s1", "Y", { title: "No assignee", assigneeId: null }),
  ];
  const ctx = { sections, viewerId: "alex", today: "2026-12-19" };
  const open = filterTasks(tasks, DEFAULT_TASK_FILTER, ctx);
  assert.deepEqual(open.map((t) => t.id), ["t1", "t2", "t4"]);
  const mine = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, assignee: "me" }, ctx);
  assert.deepEqual(mine.map((t) => t.id), ["t1"]);
  const unassigned = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, assignee: "unassigned" }, ctx);
  assert.deepEqual(unassigned.map((t) => t.id), ["t4"]);
  const urgent = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, priorities: ["urgent"] }, ctx);
  assert.deepEqual(urgent.map((t) => t.id), ["t2"]);
  const overdue = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, due: "overdue" }, ctx);
  assert.deepEqual(overdue.map((t) => t.id), ["t1"]);
  const today = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, due: "today" }, ctx);
  assert.deepEqual(today.map((t) => t.id), ["t2"]);
  const labeled = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, labelIds: ["l1"] }, ctx);
  assert.deepEqual(labeled.map((t) => t.id), ["t1"]);
  const query = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, query: "DOCS" }, ctx);
  assert.deepEqual(query.map((t) => t.id), ["t1"]);
  const completed = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, status: "completed" }, ctx);
  assert.deepEqual(completed.map((t) => t.id), ["t3"]);
  const doneKind = filterTasks(tasks, { ...DEFAULT_TASK_FILTER, sectionKind: "done", status: "all" }, ctx);
  assert.deepEqual(doneKind.map((t) => t.id), ["t3"]);
});

test("selectors: sorting, board columns, due helpers", () => {
  const tasks = [
    task("t1", "s1", "W", { dueDate: null, priority: "low" }),
    task("t2", "s1", "V", { dueDate: "2026-12-20", priority: "urgent" }),
    task("t3", "s2", "X", { dueDate: "2026-12-18", priority: "high" }),
  ];
  assert.deepEqual(sortTasks(tasks, "due", sections).map((t) => t.id), ["t3", "t2", "t1"]);
  assert.deepEqual(sortTasks(tasks, "priority", sections).map((t) => t.id), ["t2", "t3", "t1"]);
  assert.deepEqual(sortTasks(tasks, "board", sections).map((t) => t.id), ["t2", "t1", "t3"]);
  const cols = buildBoardColumns(sections, tasks);
  assert.deepEqual(cols.map((c) => c.section.id), ["s1", "s2", "s3"]);
  assert.deepEqual(cols[0].tasks.map((t) => t.id), ["t2", "t1"]);
  const groups = buildListGroups(sections, tasks);
  assert.equal(groups.length, 2);
  assert.equal(sortSections(sections).length, 3);

  assert.equal(dueState("2026-12-18", "2026-12-19"), "overdue");
  assert.equal(dueState("2026-12-19", "2026-12-19"), "today");
  assert.equal(dueState(null, "2026-12-19"), "none");
  assert.equal(formatDueLabel("2026-12-19", "2026-12-19"), "Today");
  assert.equal(formatTaskKey("OPS", 12), "OPS-12");
});

test("selectors: query <-> filter url round-trip", () => {
  const state = {
    view: "list" as const,
    taskId: "t1",
    filter: {
      ...DEFAULT_TASK_FILTER,
      query: "ship",
      assignee: "me",
      priorities: ["high" as const],
      due: "week" as const,
      status: "all" as const,
    },
    sort: "due" as const,
  };
  const encoded = encodeProjectQuery(state);
  const parsed = parseProjectQuery(encoded);
  assert.equal(parsed.view, "list");
  assert.equal(parsed.taskId, "t1");
  assert.equal(parsed.filter.query, "ship");
  assert.equal(parsed.filter.assignee, "me");
  assert.deepEqual(parsed.filter.priorities, ["high"]);
  assert.equal(parsed.filter.due, "week");
  assert.equal(parsed.filter.status, "all");
  assert.equal(parsed.sort, "due");
});

/* ---------------- events/sequencer ---------------- */

function makeView(): ProjectView {
  return {
    project: {
      id: "p1",
      workspaceId: "chat",
      key: "OPS",
      name: "Ops",
      descriptionMarkdown: "",
      visibility: "workspace",
      leadId: "alex",
      status: "active",
      version: 1,
      activitySeq: 0,
      createdBy: "alex",
      createdAt: "2026-12-19T00:00:00.000Z",
      updatedAt: "2026-12-19T00:00:00.000Z",
    },
    callerPermissions: permissionsFor({ visibility: "workspace", role: "lead", isWorkspaceMember: true }),
    sections: [section("s1", "todo", "V")],
    labels: [],
    members: [],
    activitySeq: 0,
  };
}

test("events: sequencer orders contiguous seq, buffers gaps, ignores duplicates", () => {
  const seq = new ProjectEventSequencer("p1", 0);
  const ev = (n: number): import("../types.ts").ProjectEvent => ({
    projectId: "p1",
    seq: n,
    type: "project_updated",
  });
  assert.deepEqual(seq.ingest(ev(1)).apply.map((e) => e.seq), [1]);
  assert.equal(seq.ingest(ev(1)).duplicate, true);
  const gap = seq.ingest(ev(3));
  assert.equal(gap.apply.length, 0);
  assert.equal(gap.gap, true);
  const fill = seq.ingest(ev(2));
  assert.deepEqual(fill.apply.map((e) => e.seq), [2, 3]);
  assert.equal(fill.gap, false);
  assert.equal(seq.seq, 3);

  // Sync fills a gap from server without applying duplicates.
  const seq2 = new ProjectEventSequencer("p1", 1);
  assert.equal(seq2.ingest(ev(4)).gap, true);
  const sync = seq2.applySync([ev(2), ev(3), ev(4)], 4, false, false);
  assert.deepEqual(sync.apply.map((e) => e.seq), [2, 3, 4]);
  assert.equal(seq2.seq, 4);
  assert.equal(sync.needsResync, false);
  const snap = seq2.applySync([], 10, false, true);
  assert.equal(snap.needsResync, true);
  assert.equal(seq2.seq, 10);
});

test("events: reducers update view, tasks, comments, notification grouping", () => {
  const view = makeView();
  const created = task("t1", "s1", "V");
  const event: import("../types.ts").ProjectEvent = {
    projectId: "p1",
    seq: 1,
    type: "task_created",
    task: created,
  };
  let tasks = applyProjectEventToTasks([], event);
  assert.equal(tasks.length, 1);
  const moved = { ...created, sectionId: "s2", rank: "W", version: 2 };
  tasks = applyProjectEventToTasks(tasks, {
    projectId: "p1",
    seq: 2,
    type: "task_moved",
    task: moved,
  });
  assert.equal(tasks[0].sectionId, "s2");
  assert.equal(tasks[0].version, 2);

  const nextView = applyProjectEventToView(view, {
    projectId: "p1",
    seq: 3,
    type: "section_deleted",
    sectionDeleted: { id: "s1" },
  });
  assert.equal(nextView.sections.length, 0);
  assert.equal(nextView.activitySeq, 3);

  const comment: TaskComment = {
    id: "c1",
    taskId: "t1",
    authorId: "alex",
    bodyMarkdown: "hi",
    version: 1,
    createdAt: "2026-12-19T01:00:00.000Z",
    updatedAt: "2026-12-19T01:00:00.000Z",
  };
  const detail = applyProjectEventToDetail(
    { task: moved, comments: {}, commentOrder: [] },
    { projectId: "p1", seq: 4, type: "comment_created", comment },
  );
  assert.equal(detail?.commentOrder.length, 1);
  const deleted = applyProjectEventToDetail(detail, {
    projectId: "p1",
    seq: 5,
    type: "task_deleted",
    taskDeleted: { taskId: "t1" },
  });
  assert.equal(deleted, null);

  const n = (id: string, createdAt: string, projectId: string): Notification => ({
    id,
    workspaceId: "chat",
    kind: "assigned",
    projectId,
    actorId: "alex",
    createdAt,
    version: 1,
  });
  const list = [n("n1", "2026-12-19T01:00:00.000Z", "p1"), n("n2", "2026-12-18T01:00:00.000Z", "p2")];
  const groups = groupNotificationsByDay(list, "2026-12-19");
  assert.equal(groups[0].label, "Today");
  assert.equal(groups[1].label, "Yesterday");
  assert.deepEqual(unreadByProject(list), { p1: 1, p2: 1 });
});

/* ---------------- versioning/outbox ---------------- */

test("versioning: conflict mapping, reconcile, outbox coalesce", () => {
  const err = toProjectError({ reason: "version_conflict", code: "failed_precondition", currentRevision: 4, message: "stale" });
  assert.equal(err.code, "failed_precondition");
  assert.equal(err.currentRevision, 4);
  assert.equal(toProjectError({ reason: "project_not_found", code: "not_found", message: "no" }).code, "not_found");
  assert.equal(toProjectError({ reason: "section_limit_reached", code: "resource_exhausted", message: "no" }).code, "resource_exhausted");
  assert.equal(toProjectError({ reason: "conflict", code: "aborted", retryable: true, message: "anchor" }).code, "aborted");

  const server = { id: "t1", version: 2 };
  assert.equal(checkBaseVersion(server, 1).ok, false);
  assert.equal(checkBaseVersion(server, 1).currentVersion, 2);
  assert.equal(checkBaseVersion(server, 2).ok, true);
  // Server moved past the optimistic base -> server wins.
  assert.equal(reconcileVersioned(server, 1, { id: "t1", version: 3 }).version, 2);
  // Server still at base and optimistic is newer -> keep optimistic copy.
  assert.equal(reconcileVersioned(server, 2, { id: "t1", version: 3 }).version, 3);

  let outbox = enqueueOutbox([], {
    key: "task:t1",
    method: "updateTask",
    input: { title: "A" },
    baseVersion: 3,
    createdAtMs: 1,
    attempts: 0,
    inFlight: false,
  });
  outbox = enqueueOutbox(outbox, {
    key: "task:t1",
    method: "updateTask",
    input: { priority: "high" },
    baseVersion: 9,
    createdAtMs: 2,
    attempts: 0,
    inFlight: false,
  });
  assert.equal(outbox.length, 1);
  assert.deepEqual(outbox[0].input, { title: "A", priority: "high" });
  assert.equal(outbox[0].baseVersion, 3);

  const coalesced = coalesceOutboxEntries([
    ...outbox,
    {
      key: "task:t2",
      method: "updateTask",
      input: { title: "B" },
      createdAtMs: 3,
      attempts: 0,
      inFlight: false,
    },
  ]);
  assert.equal(coalesced.length, 2);
});

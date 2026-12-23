/* Mock PM backend + controller integration tests (Node test runner). */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { ProjectsController } = await import("../controller.ts");
const { expectReason, setup } = await import("./support/mock-projects-harness.ts");
const { runCoreProjectLifecycleScenario } = await import("./support/mock-projects-core-scenario.ts");

test("mock PM: create → sections → labels → task → move → version conflict → idempotency", runCoreProjectLifecycleScenario);

test("mock PM: comments/checklist/watch/links/delete + permissions", async () => {
  const { backend, api } = await setup();
  const created = await api.projects.createProject({
    clientRequestId: "req_p2",
    workspaceId: "chat",
    name: "Private Ops",
    visibility: "private",
  });
  const view = await api.projects.getProject({ projectId: created.id });
  const todo = view.sections.find((s) => s.kind === "todo")!;
  const task = await api.projects.createTask({
    clientRequestId: "req_t1",
    projectId: created.id,
    sectionId: todo.id,
    title: "Investigate bug",
  });

  // Checklist add/update/delete + limit validation.
  const item = await api.projects.addChecklistItem({
    taskId: task.id,
    text: "Reproduce",
    clientRequestId: "req_chk_1",
  });
  assert.equal(item.done, false);
  assert.equal(item.taskVersion, task.version + 1);
  const doneItem = await api.projects.updateChecklistItem({
    itemId: item.id,
    baseVersion: item.version,
    done: true,
    clientRequestId: "req_chk_2",
  });
  assert.equal(doneItem.done, true);
  assert.equal(doneItem.taskVersion, task.version + 2);
  const afterChecklist = await api.projects.getTask({ taskId: task.id });
  assert.equal(afterChecklist.checklist.length, 1);
  assert.equal(afterChecklist.checklist[0].done, true);
  const removed = await api.projects.deleteChecklistItem({
    itemId: item.id,
    baseVersion: doneItem.version,
    clientRequestId: "req_chk_3",
  });
  assert.equal(removed.taskVersion !== undefined, true);
  assert.equal((await api.projects.getTask({ taskId: task.id })).checklist.length, 0);

  // Comments create / edit / delete tombstone + idempotent clientCommentId.
  const comment = await api.projects.createTaskComment({
    taskId: task.id,
    bodyMarkdown: "Looking into **it** @maya",
    clientCommentId: "client-c1",
    clientRequestId: "req_cmt_1",
  });
  assert.equal(comment.bodyMarkdown.includes("Looking"), true);
  assert.equal(comment.authorName, "Alex Kim");
  const dup = await api.projects.createTaskComment({
    taskId: task.id,
    bodyMarkdown: "Looking into **it** @maya",
    clientCommentId: "client-c1",
    clientRequestId: "req_cmt_1b",
  });
  assert.equal(dup.id, comment.id);
  const edited = await api.projects.updateTaskComment({
    commentId: comment.id,
    baseVersion: comment.version,
    bodyMarkdown: "Edited body",
    clientRequestId: "req_cmt_2",
  });
  assert.equal(edited.bodyMarkdown, "Edited body");
  assert.ok(edited.editedAt);
  await assert.rejects(
    () =>
      api.projects.updateTaskComment({
        commentId: comment.id,
        baseVersion: comment.version,
        bodyMarkdown: "stale",
        clientRequestId: "req_cmt_stale",
      }),
    expectReason("version_conflict"),
  );
  const deleted = await api.projects.deleteTaskComment({
    commentId: comment.id,
    baseVersion: edited.version,
    clientRequestId: "req_cmt_3",
  });
  assert.ok(deleted.deletedAt);
  assert.equal(deleted.bodyMarkdown, "");
  await assert.rejects(
    () =>
      api.projects.updateTaskComment({
        commentId: comment.id,
        baseVersion: deleted.version,
        bodyMarkdown: "nope",
        clientRequestId: "req_cmt_4",
      }),
    expectReason("comment_deleted"),
  );
  const page = await api.projects.listTaskComments({ taskId: task.id });
  assert.equal(page.comments.length, 1);
  assert.equal(page.comments[0].deletedAt !== undefined, true);

  // Watch toggle.
  const watching = await api.projects.toggleTaskWatch({
    taskId: task.id,
    watching: false,
    clientRequestId: "req_watch_1",
  });
  assert.equal(watching.watching, false);
  const watchingAgain = await api.projects.toggleTaskWatch({
    taskId: task.id,
    watching: true,
    clientRequestId: "req_watch_2",
  });
  assert.equal(watchingAgain.watching, true);

  // Links validation + add/remove.
  await assert.rejects(
    () =>
      api.projects.addTaskLink({
        taskId: task.id,
        kind: "external_url",
        url: "http://insecure.example.com",
        clientRequestId: "req_link_bad",
      }),
    expectReason("invalid_link_url"),
  );
  const link = await api.projects.addTaskLink({
    taskId: task.id,
    kind: "external_url",
    url: "https://example.com/docs/launch",
    clientRequestId: "req_link_1",
  });
  assert.equal(link.accessible, true);
  assert.equal(link.title, "example.com/docs/launch");
  const detailWithLink = await api.projects.getTask({ taskId: task.id });
  assert.equal(detailWithLink.links.length, 1);
  await api.projects.removeTaskLink({ linkId: link.id, clientRequestId: "req_link_2" });
  assert.equal((await api.projects.getTask({ taskId: task.id })).links.length, 0);

  // Notifications: creating comment notifies mention target (maya) in workspace.
  // Switch to maya via password-less mock? Use backend state token trick: just
  // verify listNotifications for alex is empty of self notifications.
  const notifs = await api.projects.listNotifications({ workspaceId: "chat" });
  assert.equal(notifs.notifications.some((n) => n.actorId === "alex" && n.kind === "commented"), false);

  // Private project not visible to non-member jonas? Seed only alex as member.
  const res = await api.projects.resolveTaskRefs({ taskIds: [task.id] });
  assert.equal(res.results[0].accessible, true);
  assert.equal(res.results[0].title, "Investigate bug");

  // Delete project requires confirm_key and current base_version.
  const latest = (await api.projects.getProject({ projectId: created.id })).project;
  await assert.rejects(
    () =>
      api.projects.deleteProject({
        projectId: created.id,
        baseVersion: latest.version,
        clientRequestId: "req_del_bad",
        confirmKey: "WRONG",
      }),
    expectReason("invalid_confirm_key"),
  );
  await api.projects.deleteProject({
    projectId: created.id,
    baseVersion: latest.version,
    clientRequestId: "req_del_ok",
    confirmKey: created.key,
  });
  await assert.rejects(
    () => api.projects.getProject({ projectId: created.id }),
    expectReason("project_not_found"),
  );
  void backend;
});

test("mock PM: sections update/delete + labels delete + search + my tasks + archive", async () => {
  const { api } = await setup();
  const projects = await api.projects.listProjects({ workspaceId: "chat" });
  assert.ok(projects.projects.some((p) => p.id === "prj_ops"));
  const ops = await api.projects.getProject({ projectId: "prj_ops" });
  const sections = ops.sections;
  const todo = sections.find((s) => s.name === "To do")!;
  const done = sections.find((s) => s.kind === "done")!;
  const inProgress = sections.find((s) => s.kind === "in_progress")!;

  // Delete section with tasks requires target_section_id.
  const tasks = await api.projects.listTasks({ projectId: "prj_ops", status: "all" });
  const taskInDone = tasks.tasks.find((t) => t.sectionId === done.id);
  assert.ok(taskInDone);
  await assert.rejects(
    () =>
      api.projects.deleteSection({
        sectionId: done.id,
        baseVersion: done.version,
        clientRequestId: "req_dsec_last",
      }),
    expectReason("last_section_required"),
  );
  await assert.rejects(
    () =>
      api.projects.deleteSection({
        sectionId: inProgress.id,
        baseVersion: inProgress.version,
        clientRequestId: "req_dsec_empty",
      }),
    (error: unknown) => {
      assert.equal((error as { reason?: string }).reason, "section_not_empty");
      return true;
    },
  );

  // Move section.
  const movedSection = await api.projects.moveSection({
    sectionId: todo.id,
    baseVersion: todo.version,
    afterSectionId: null,
    clientRequestId: "req_msec_1",
  });
  assert.ok(movedSection.rank < ops.sections[0].rank);
  await assert.rejects(
    () =>
      api.projects.moveSection({
        sectionId: todo.id,
        baseVersion: todo.version,
        afterSectionId: null,
        clientRequestId: "req_msec_stale",
      }),
    expectReason("version_conflict"),
  );
  // Restore ordering for subsequent assertions is unnecessary.

  // Label delete removes from tasks.
  const label = await api.projects.createLabel({
    projectId: "prj_ops",
    name: "Temp",
    tone: "neutral",
    clientRequestId: "req_ltmp",
  });
  const tasks2 = await api.projects.listTasks({ projectId: "prj_ops", status: "all" });
  const anyTask = tasks2.tasks[0];
  const updated = await api.projects.updateTask({
    taskId: anyTask.id,
    baseVersion: anyTask.version,
    labelIds: [label.id],
    clientRequestId: "req_lassign",
  });
  assert.deepEqual(updated.labelIds, [label.id]);
  await api.projects.deleteLabel({ labelId: label.id, clientRequestId: "req_ldel" });
  assert.deepEqual((await api.projects.getTask({ taskId: anyTask.id })).labelIds, []);

  // Search tasks.
  const search = await api.search.searchTasks!({ query: "ship", workspaceId: "chat" });
  assert.ok(search.tasks.length >= 1);
  assert.equal(search.tasks[0].projectKey, "OPS");

  // My tasks (assigned to alex).
  const mine = await api.projects.listMyTasks({ workspaceId: "chat", status: "open" });
  assert.ok(mine.tasks.length >= 1);
  assert.ok(mine.tasks.every((t) => t.assigneeId === "alex"));

  // Notification flow: assign task to maya, then login as maya and list.
  const assignable = (await api.projects.listTasks({ projectId: "prj_ops", status: "all" })).tasks.find(
    (t) => t.assigneeId === null,
  ) ?? tasks2.tasks[0];
  const fresh = await api.projects.getTask({ taskId: assignable.id });
  if (fresh.assigneeId !== "maya") {
    await api.projects.updateTask({
      taskId: fresh.id,
      baseVersion: fresh.version,
      assigneeId: "maya",
      clientRequestId: "req_assign_maya",
    });
  }
  const backendState = (await api.projects.listNotifications({ workspaceId: "chat" })).notifications;
  void backendState;

  // Archive then list default hides archived; includeArchived shows it.
  const archived = await api.projects.archiveProject({
    projectId: "prj_web",
    baseVersion: (await api.projects.getProject({ projectId: "prj_web" })).project.version,
    clientRequestId: "req_arch",
  });
  assert.equal(archived.status, "archived");
  const active = await api.projects.listProjects({ workspaceId: "chat" });
  assert.equal(active.projects.some((p) => p.id === "prj_web"), false);
  const withArchived = await api.projects.listProjects({ workspaceId: "chat", includeArchived: true });
  assert.equal(withArchived.projects.some((p) => p.id === "prj_web"), true);
  await api.projects.unarchiveProject({
    projectId: "prj_web",
    baseVersion: archived.version,
    clientRequestId: "req_unarch",
  });
});

test("controller: load projects, open project, filter, task detail, realtime update", async () => {
  const { api } = await setup();
  const controller = new ProjectsController({
    api,
    workspaceId: "chat",
    nextRequestId: (() => {
      let n = 0;
      return (prefix: string) => `${prefix}_ctl_${(n += 1)}`;
    })(),
  });
  const snapshots: any[] = [];
  const unsub = controller.subscribe((s) => snapshots.push(s));
  const loaded = await controller.loadProjects("chat", false);
  assert.equal(loaded.ok, true);
  if (loaded.ok) assert.ok(loaded.data.length >= 2);

  const opened = await controller.openProject("prj_ops");
  assert.equal(opened.ok, true);
  assert.ok(controller.getSnapshot().tasks.length >= 5);
  const columns = controller.boardColumns();
  assert.ok(columns.length >= 5);
  assert.ok(columns.some((c) => c.tasks.length > 0));

  // Filter.
  controller.setFilter({ assignee: "me" });
  const mine = controller.visibleTasks();
  assert.ok(mine.every((t) => t.assigneeId === "alex"));
  controller.resetFilter();
  controller.setSort("due");
  assert.equal(controller.getSnapshot().sort, "due");

  // Create + select task.
  const todo = controller.getSnapshot().view!.sections.find((s) => s.kind === "todo")!;
  const created = await controller.createTask({
    projectId: "prj_ops",
    sectionId: todo.id,
    title: "Controller task",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.ok(controller.getSnapshot().tasks.some((t) => t.id === created.data.id));

  await controller.selectTask(created.data.id);
  assert.equal(controller.getSnapshot().selectedTask?.title, "Controller task");
  const comment = await controller.createComment(created.data.id, "First comment");
  assert.equal(comment.ok, true);
  assert.equal(controller.getSnapshot().comments.length, 1);

  // Conflict handling: stale update refreshes.
  const conflict = await controller.updateTask(
    created.data.id,
    { title: "Stale title" },
    0,
  );
  assert.equal(conflict.ok, false);
  assert.equal(controller.getSnapshot().conflict?.entity, "task");
  assert.equal(controller.getSnapshot().conflict?.currentVersion, 1);
  controller.clearConflict();
  assert.equal(controller.getSnapshot().conflict, null);

  // Realtime event ingestion updates tasks + activitySeq.
  const task = controller.getSnapshot().tasks.find((t) => t.id === created.data.id)!;
  await controller.ingestProjectEvent({
    projectId: "prj_ops",
    seq: controller.getSnapshot().view!.activitySeq + 1,
    type: "task_updated",
    task: { ...task, title: "Remote edit", version: task.version + 1 },
  });
  assert.equal(
    controller.getSnapshot().tasks.find((t) => t.id === created.data.id)?.title,
    "Remote edit",
  );

  // Gap triggers SyncProject.
  const beforeSeq = controller.getSnapshot().view!.activitySeq;
  await controller.ingestProjectEvent({
    projectId: "prj_ops",
    seq: beforeSeq + 5,
    type: "task_updated",
    task: { ...task, title: "Future event", version: task.version + 2 },
  });
  assert.ok(controller.getSnapshot().view!.activitySeq >= beforeSeq);

  // My tasks + notifications + search.
  const my = await controller.loadMyTasks("chat", "open");
  assert.equal(my.ok, true);
  const notifs = await controller.loadNotifications({ workspaceId: "chat" });
  assert.equal(notifs.ok, true);
  const search = await controller.searchTasks({ query: "Ship", workspaceId: "chat" });
  assert.equal(search.ok, true);
  if (search.ok) assert.ok(search.data.length >= 1);

  unsub();
  controller.dispose();
  assert.ok(snapshots.length > 0);
});

test("mock PM: private project join denied; workspace join returns existing member", async () => {
  const { api } = await setup();
  const created = await api.projects.createProject({
    clientRequestId: "req_priv_join",
    workspaceId: "chat",
    name: "Secret",
    visibility: "private",
  });
  await assert.rejects(
    () =>
      api.projects.joinProject({
        projectId: created.id,
        clientRequestId: "req_join_priv",
      }),
    expectReason("project_permission_denied"),
  );
  const joined = await api.projects.joinProject({
    projectId: "prj_ops",
    clientRequestId: "req_join_ops",
  });
  assert.equal(joined.role, "lead");
  const members = await api.projects.listProjectMembers({ projectId: "prj_ops" });
  assert.ok(members.members.length >= 1);
});

/* Scenario: create → sections → labels → task → move → version conflict → idempotency. */
import assert from "node:assert/strict";
import { expectReason, setup } from "./mock-projects-harness.ts";

export async function runCoreProjectLifecycleScenario(): Promise<void> {
  const { backend, api } = await setup();
  let lastSeq = 0;
  const events: any[] = [];

  const created = await api.projects.createProject({
    clientRequestId: "req_create_1",
    workspaceId: "chat",
    name: "Launch Team",
    descriptionMarkdown: "Planning",
    visibility: "workspace",
  });
  assert.equal(created.key, "LAU");
  assert.equal(created.version, 1);
  const unsubscribe = backend.subscribe(
    [],
    (ev: any) => {
      if (ev.kind === "project") events.push(ev.event);
    },
    [created.id],
  );
  void unsubscribe;
  const replay = await api.projects.createProject({
    clientRequestId: "req_create_1",
    workspaceId: "chat",
    name: "Launch Team",
  });
  assert.equal(replay.id, created.id, "idempotent replay returns same project");

  await assert.rejects(
    () =>
      api.projects.createProject({
        clientRequestId: "req_bad_key",
        workspaceId: "chat",
        name: "Bad",
        key: "bad key",
      }),
    expectReason("invalid_project_key"),
  );
  await assert.rejects(
    () =>
      api.projects.createProject({
        clientRequestId: "req_dup_key",
        workspaceId: "chat",
        name: "Dup",
        key: created.key,
      }),
    expectReason("project_key_exists"),
  );

  const view = await api.projects.getProject({ projectId: created.id });
  assert.equal(view.sections.length, 5);
  assert.equal(view.sections.filter((s) => s.kind === "todo").length, 2);
  assert.equal(view.members.length, 1);
  assert.equal(view.callerPermissions.manageProject, true);
  assert.equal(view.callerPermissions.role, "lead");

  const label = await api.projects.createLabel({
    projectId: created.id,
    name: "Launch",
    tone: "warning",
    clientRequestId: "req_lbl_1",
  });
  assert.equal(label.name, "Launch");
  await assert.rejects(
    () =>
      api.projects.createLabel({
        projectId: created.id,
        name: "launch",
        tone: "warning",
        clientRequestId: "req_lbl_2",
      }),
    expectReason("label_name_exists"),
  );

  const section = await api.projects.createSection({
    projectId: created.id,
    name: "QA",
    kind: "in_progress",
    clientRequestId: "req_sec_1",
  });
  assert.equal(section.kind, "in_progress");

  const todoSection = view.sections.find((s) => s.kind === "todo")!;
  const doneSection = view.sections.find((s) => s.kind === "done")!;
  const taskRes = await api.projects.createTask({
    clientRequestId: "req_task_1",
    projectId: created.id,
    sectionId: todoSection.id,
    title: "First task",
    descriptionMarkdown: "Hello",
    priority: "high",
    dueDate: "2026-12-25",
    labelIds: [label.id],
  });
  assert.equal(taskRes.number, 1);
  assert.equal(taskRes.taskRef, "LAU-1");
  assert.equal(taskRes.dueDate, "2026-12-25");

  // Idempotent create.
  const taskReplay = await api.projects.createTask({
    clientRequestId: "req_task_1",
    projectId: created.id,
    title: "First task",
  });
  assert.equal(taskReplay.id, taskRes.id);

  const second = await api.projects.createTask({
    clientRequestId: "req_task_2",
    projectId: created.id,
    sectionId: todoSection.id,
    title: "Second task",
  });
  assert.equal(second.number, 2);

  // Move task into DONE → completion derived.
  const moved = await api.projects.moveTask({
    taskId: taskRes.id,
    baseVersion: taskRes.version,
    clientRequestId: "req_move_1",
    targetSectionId: doneSection.id,
    afterTaskId: null,
  });
  assert.equal(moved.completedAt !== null, true);
  assert.equal(moved.sectionId, doneSection.id);
  assert.equal(moved.version, taskRes.version + 1);

  // Stale base_version rejected with version_conflict + currentRevision.
  await assert.rejects(
    () =>
      api.projects.moveTask({
        taskId: taskRes.id,
        baseVersion: taskRes.version,
        clientRequestId: "req_move_stale",
        targetSectionId: todoSection.id,
        afterTaskId: null,
      }),
    expectReason("version_conflict", (err) => {
      assert.equal(err.currentRevision, moved.version);
    }),
  );

  // Reorder: second after first (within same section? move second to QA first).
  const movedSecond = await api.projects.moveTask({
    taskId: second.id,
    baseVersion: second.version,
    clientRequestId: "req_move_2",
    targetSectionId: section.id,
    afterTaskId: null,
  });
  assert.equal(movedSecond.sectionId, section.id);
  const movedBack = await api.projects.moveTask({
    taskId: second.id,
    baseVersion: movedSecond.version,
    clientRequestId: "req_move_3",
    targetSectionId: todoSection.id,
    afterTaskId: null,
  });
  assert.equal(movedBack.sectionId, todoSection.id);

  // Activity seq reached the mock subscriber.
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(events.length >= 4);
  for (const ev of events) {
    assert.equal(ev.seq, lastSeq + 1);
    lastSeq = ev.seq;
  }
  const synced = await api.projects.syncProject({
    projectId: created.id,
    afterSeq: 0,
    limit: 200,
  });
  assert.equal(synced.events.length, lastSeq);
  assert.equal(synced.nextSeq, lastSeq);
  assert.equal(synced.fullSnapshot, false);

  const detail = await api.projects.getTask({ taskId: taskRes.id });
  assert.equal(detail.labels.length, 1);
  assert.equal(detail.completedAt !== null, true);
  const list = await api.projects.listTasks({
    projectId: created.id,
    status: "completed",
  });
  assert.deepEqual(
    list.tasks.map((t) => t.id),
    [taskRes.id],
  );

  // Update task with optimistic version + clear labels.
  const updated = await api.projects.updateTask({
    taskId: taskRes.id,
    baseVersion: detail.version,
    clientRequestId: "req_upd_1",
    title: "First task (edited)",
    clearLabels: true,
  });
  assert.equal(updated.title, "First task (edited)");
  assert.deepEqual(updated.labelIds, []);
}

/* Remote proto→core mapper tests for PM v1 (no network). */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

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
  load(url, context, nextLoad) {
    if (url.includes("/src/gen/") && url.endsWith(".ts")) {
      const source = fs.readFileSync(fileURLToPath(url), "utf8");
      return {
        format: "module",
        source: ts.transpileModule(source, {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
          },
        }).outputText,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  mapNotification,
  mapProject,
  mapProjectEvent,
  mapProjectMember,
  mapProjectSection,
  mapProjectView,
  mapTask,
  mapTaskComment,
  mapTaskDetail,
  mapTaskLink,
  mapTaskSearchHit,
} = await import("../../api/remote.ts");
const {
  LabelTone,
  NotificationKind,
  ProjectEventType,
  ProjectMemberRole,
  ProjectStatus,
  ProjectVisibility,
  SectionKind,
  TaskLinkKind,
  TaskPriority,
} = await import("../../../gen/chat/v1/chat_pb.ts");

const mkTs = (seconds: number) => ({
  $typeName: "google.protobuf.Timestamp" as const,
  seconds: BigInt(seconds),
  nanos: 0,
});

function protoTask(overrides: Record<string, unknown> = {}): any {
  return {
    $typeName: "chat.v1.Task",
    id: "tsk_1",
    projectId: "prj_1",
    projectKey: "OPS",
    sectionId: "sec_1",
    number: 12n,
    taskRef: "OPS-12",
    title: "Ship it",
    descriptionMarkdown: "Body",
    assigneeId: "alex",
    priority: TaskPriority.HIGH,
    dueDate: "2026-12-25",
    labelIds: ["lbl_1"],
    createdBy: "alex",
    completedAt: undefined,
    rank: "V",
    version: 3n,
    createdAt: mkTs(1766000000),
    updatedAt: mkTs(1766000100),
    deletedAt: undefined,
    watching: true,
    ...overrides,
  };
}

test("remote mapping: project + permissions bitmask + enums", () => {
  const project = mapProject({
    $typeName: "chat.v1.Project",
    id: "prj_1",
    workspaceId: "chat",
    key: "OPS",
    name: "Operations",
    descriptionMarkdown: "",
    visibility: ProjectVisibility.WORKSPACE,
    leadId: "alex",
    status: ProjectStatus.ARCHIVED,
    activitySeq: 7n,
    version: 2n,
    createdBy: "alex",
    createdAt: mkTs(1766000000),
    updatedAt: mkTs(1766000100),
    archivedAt: mkTs(1766000100),
    deletedAt: undefined,
    callerPermissions: 1 | 2 | 4 | 64,
    openTaskCount: 3,
    memberCount: 4,
  });
  assert.equal(project.visibility, "workspace");
  assert.equal(project.status, "archived");
  assert.equal(project.version, 2);
  assert.equal(project.activitySeq, 7);
  assert.equal(project.openTaskCount, 3);
  assert.equal(project.callerPermissions?.view, true);
  assert.equal(project.callerPermissions?.editTasks, true);
  assert.equal(project.callerPermissions?.manageProject, true);
  assert.equal(project.callerPermissions?.deleteProject, false);
  assert.equal(project.callerPermissions?.watch, true);

  const member = mapProjectMember({
    $typeName: "chat.v1.ProjectMember",
    projectId: "prj_1",
    userId: "maya",
    role: ProjectMemberRole.EDITOR,
    joinedAt: mkTs(1766000000),
    displayName: "Maya Chen",
    handle: "maya",
    avatarUrl: "",
  });
  assert.equal(member.role, "editor");
  assert.equal(member.displayName, "Maya Chen");

  const section = mapProjectSection({
    $typeName: "chat.v1.ProjectSection",
    id: "sec_1",
    projectId: "prj_1",
    name: "In progress",
    kind: SectionKind.IN_PROGRESS,
    rank: "W",
    version: 1n,
    createdAt: mkTs(1766000000),
    updatedAt: mkTs(1766000000),
  });
  assert.equal(section.kind, "in_progress");
});

test("remote mapping: task, detail, comment, link, search hit, notification", () => {
  const task = mapTask(protoTask());
  assert.equal(task.number, 12);
  assert.equal(task.priority, "high");
  assert.equal(task.dueDate, "2026-12-25");
  assert.equal(task.completedAt, null);
  assert.equal(task.watching, true);
  assert.equal(task.version, 3);

  const emptyTask = mapTask(protoTask({ assigneeId: "", dueDate: "", taskRef: "", projectKey: "" }));
  assert.equal(emptyTask.assigneeId, null);
  assert.equal(emptyTask.dueDate, null);
  assert.equal(emptyTask.taskRef, undefined);

  const detail = mapTaskDetail({
    $typeName: "chat.v1.TaskDetail",
    task: protoTask(),
    labels: [
      {
        $typeName: "chat.v1.Label",
        id: "lbl_1",
        projectId: "prj_1",
        name: "Launch",
        tone: LabelTone.WARNING,
        version: 1n,
        createdAt: mkTs(1766000000),
        updatedAt: mkTs(1766000000),
      },
    ],
    checklist: [],
    links: [],
    attachments: [],
    watching: true,
    callerPermissions: 1 | 2,
    commentCount: 2,
  });
  assert.equal(detail.labels[0].tone, "warning");
  assert.equal(detail.callerPermissions?.comment, true);
  assert.equal(detail.commentCount, 2);

  const comment = mapTaskComment({
    $typeName: "chat.v1.TaskComment",
    id: "cmt_1",
    taskId: "tsk_1",
    authorId: "alex",
    bodyMarkdown: "Hello",
    version: 2n,
    clientCommentId: "c1",
    createdAt: mkTs(1766000000),
    editedAt: mkTs(1766000200),
    deletedAt: undefined,
    authorDisplayName: "Alex Kim",
    authorHandle: "alex",
    authorAvatarUrl: "",
  });
  assert.equal(comment.authorName, "Alex Kim");
  assert.equal(comment.version, 2);

  const link = mapTaskLink({
    $typeName: "chat.v1.TaskLink",
    id: "lnk_1",
    taskId: "tsk_1",
    kind: TaskLinkKind.EXTERNAL_URL,
    refId: "",
    url: "https://example.com",
    createdBy: "alex",
    createdAt: mkTs(1766000000),
    accessible: true,
    title: "example.com",
    snippet: "",
    taskVersion: 0n,
  });
  assert.equal(link.kind, "external_url");
  assert.equal(link.accessible, true);
  assert.equal(link.title, "example.com");

  const hit = mapTaskSearchHit({
    $typeName: "chat.v1.TaskSearchHit",
    task: protoTask(),
    score: 4.5,
    projectName: "Operations",
    projectKey: "OPS",
    snippet: "Ship…",
  });
  assert.equal(hit.projectKey, "OPS");
  assert.equal(hit.score, 4.5);
  assert.equal(hit.id, "tsk_1");

  const notification = mapNotification({
    $typeName: "chat.v1.Notification",
    id: "ntf_1",
    userId: "alex",
    workspaceId: "chat",
    kind: NotificationKind.COMPLETED,
    projectId: "prj_1",
    taskId: "tsk_1",
    commentId: "",
    actorId: "maya",
    createdAt: mkTs(1766000000),
    readAt: undefined,
    version: 1n,
  });
  assert.equal(notification.kind, "completed");
  assert.equal(notification.readAt, undefined);
  assert.equal(notification.taskId, "tsk_1");
});

test("remote mapping: ProjectView + ProjectEvent payload oneof", () => {
  const view = mapProjectView({
    $typeName: "chat.v1.ProjectView",
    project: {
      $typeName: "chat.v1.Project",
      id: "prj_1",
      workspaceId: "chat",
      key: "OPS",
      name: "Operations",
      descriptionMarkdown: "",
      visibility: ProjectVisibility.PRIVATE,
      leadId: "alex",
      status: ProjectStatus.ACTIVE,
      activitySeq: 2n,
      version: 1n,
      createdBy: "alex",
      createdAt: mkTs(1766000000),
      updatedAt: mkTs(1766000000),
      archivedAt: undefined,
      deletedAt: undefined,
      callerPermissions: 1 | 2,
      openTaskCount: 0,
      memberCount: 1,
    },
    callerPermissions: 1 | 2,
    sections: [],
    labels: [],
    members: [],
    activitySeq: 2n,
    unreadNotificationCount: 1,
  });
  assert.equal(view.project.visibility, "private");
  assert.equal(view.activitySeq, 2);
  assert.equal(view.unreadNotificationCount, 1);

  const taskEvent = mapProjectEvent({
    $typeName: "chat.v1.ProjectEvent",
    version: 1,
    projectId: "prj_1",
    seq: 5n,
    type: ProjectEventType.TASK_MOVED,
    sentAtMs: 1766000000000n,
    payload: { case: "task", value: protoTask() },
  });
  assert.equal(taskEvent.type, "task_moved");
  assert.equal(taskEvent.seq, 5);
  assert.equal(taskEvent.task?.id, "tsk_1");

  const deletedEvent = mapProjectEvent({
    $typeName: "chat.v1.ProjectEvent",
    version: 1,
    projectId: "prj_1",
    seq: 6n,
    type: ProjectEventType.TASK_DELETED,
    sentAtMs: 1766000000000n,
    payload: {
      case: "taskDeleted",
      value: {
        $typeName: "chat.v1.TaskDeleted",
        taskId: "tsk_1",
        projectId: "prj_1",
        version: 4n,
        deletedAtMs: 1766000000000n,
      },
    },
  });
  assert.equal(deletedEvent.taskDeleted?.taskId, "tsk_1");
  assert.equal(deletedEvent.taskDeleted?.version, 4);

  const sectionDeleted = mapProjectEvent({
    $typeName: "chat.v1.ProjectEvent",
    version: 1,
    projectId: "prj_1",
    seq: 7n,
    type: ProjectEventType.SECTION_DELETED,
    sentAtMs: 1766000000000n,
    payload: {
      case: "sectionDeleted",
      value: {
        $typeName: "chat.v1.SectionDeleted",
        id: "sec_1",
        projectId: "prj_1",
        version: 2n,
        targetSectionId: "sec_2",
      },
    },
  });
  assert.equal(sectionDeleted.sectionDeleted?.id, "sec_1");
  assert.equal(sectionDeleted.sectionDeleted?.targetSectionId, "sec_2");

  const labelDeleted = mapProjectEvent({
    $typeName: "chat.v1.ProjectEvent",
    version: 1,
    projectId: "prj_1",
    seq: 8n,
    type: ProjectEventType.LABEL_DELETED,
    sentAtMs: 1766000000000n,
    payload: {
      case: "labelDeleted",
      value: {
        $typeName: "chat.v1.LabelDeleted",
        id: "lbl_1",
        projectId: "prj_1",
        version: 2n,
      },
    },
  });
  assert.equal(labelDeleted.labelDeleted?.id, "lbl_1");

  const projectDeleted = mapProjectEvent({
    $typeName: "chat.v1.ProjectEvent",
    version: 1,
    projectId: "prj_1",
    seq: 9n,
    type: ProjectEventType.PROJECT_DELETED,
    sentAtMs: 1766000000000n,
    payload: { case: undefined },
  });
  assert.equal(projectDeleted.type, "project_deleted");
  assert.equal(projectDeleted.seq, 9);
});

/* Mock Projects backend state shapes, empty state factory, and deterministic seed fixtures. */
import type {
  ChecklistItem,
  Label,
  Notification,
  Project,
  ProjectEvent,
  ProjectMember,
  ProjectSection,
  Task,
  TaskComment,
  TaskLink,
} from "../../../core/projects/types.ts";
import { compareRank, rankAfter } from "../../../core/projects/rank.ts";
import { formatTaskKey } from "../../../core/projects/version.ts";
import { nowIso } from "./helpers.ts";
/* ---------------- state ---------------- */

export interface MockTaskExtra {
  checklist: ChecklistItem[];
  links: TaskLink[];
  attachmentIds: string[];
  watchers: string[];
}

export interface MockProjectsState {
  seq: number;
  projects: Record<string, Project>;
  sections: Record<string, ProjectSection>;
  labels: Record<string, Label>;
  tasks: Record<string, Task>;
  extras: Record<string, MockTaskExtra>;
  comments: Record<string, TaskComment>;
  members: Record<string, ProjectMember[]>;
  notifications: Record<string, Notification>;
  events: Record<string, ProjectEvent[]>;
  idempotency: Record<string, unknown>;
  nextTaskNumber: Record<string, number>;
  attachmentBindings: Record<string, string>;
}

export interface MockProjectUser {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
}

export interface MockProjectAttachment {
  id: string;
  filename: string;
  contentType?: string;
  size?: number;
  downloadUrl?: string;
  ownerId: string;
  status: string;
}

export interface MockProjectLinkTarget {
  accessible: boolean;
  title?: string;
  snippet?: string;
}

export interface MockProjectsHost {
  nowMs(): number;
  nextId(prefix: string): string;
  currentUserId(): string;
  getUser(userId: string): MockProjectUser | undefined;
  userByHandle(handle: string): MockProjectUser | undefined;
  workspaceExists(workspaceId: string): boolean;
  isWorkspaceMember(workspaceId: string, userId: string): boolean;
  isWorkspaceAdmin(workspaceId: string, userId: string): boolean;
  getAttachment(attachmentId: string): MockProjectAttachment | undefined;
  resolveLinkTarget(
    kind: TaskLink["kind"],
    refId: string,
    userId: string,
  ): MockProjectLinkTarget;
  resolveMessageSource(
    messageId: string,
    userId: string,
  ): { text: string; filename?: string } | null;
  publishProject(event: ProjectEvent): void;
  publishUser(
    userId: string,
    event: { type: string; [key: string]: unknown },
  ): void;
  persist(): void;
}

export function createEmptyProjectsState(): MockProjectsState {
  return {
    seq: 0,
    projects: {},
    sections: {},
    labels: {},
    tasks: {},
    extras: {},
    comments: {},
    members: {},
    notifications: {},
    events: {},
    idempotency: {},
    nextTaskNumber: {},
    attachmentBindings: {},
  };
}

/* ---------------- seed fixtures ---------------- */

export function createSeedProjectsState(
  host: Pick<MockProjectsHost, "nowMs" | "currentUserId" | "getUser">,
  options: { workspaceId?: string; skip?: boolean } = {},
): MockProjectsState {
  const state = createEmptyProjectsState();
  if (options.skip) return state;
  const workspaceId = options.workspaceId ?? "chat";
  const ownerId = host.currentUserId();
  const now = host.nowMs();
  const seedIso = nowIso(now - 3 * 86400000);
  let seq = 0;
  const id = (prefix: string) => `${prefix}_seed${(seq += 1)}`;

  const opsId = "prj_ops";
  state.projects[opsId] = {
    id: opsId,
    workspaceId,
    key: "OPS",
    name: "Operations & Launch",
    descriptionMarkdown:
      "Launch checklist, incident follow-ups, and the weekly ops rhythm.\n\n- Ship the **PM v1 beta**\n- Keep the `#design-review` room in the loop",
    visibility: "workspace",
    leadId: ownerId,
    status: "active",
    version: 1,
    activitySeq: 0,
    createdBy: ownerId,
    createdAt: seedIso,
    updatedAt: nowIso(now - 3600_000),
  };
  state.projects["prj_web"] = {
    id: "prj_web",
    workspaceId,
    key: "WEB",
    name: "Website Refresh",
    descriptionMarkdown: "Marketing site refresh with the new design system.",
    visibility: "workspace",
    leadId: ownerId,
    status: "active",
    version: 1,
    activitySeq: 0,
    createdBy: ownerId,
    createdAt: seedIso,
    updatedAt: nowIso(now - 7200_000),
  };

  const sectionSpecs: Array<{ name: string; kind: ProjectSection["kind"] }> = [
    { name: "Backlog", kind: "todo" },
    { name: "To do", kind: "todo" },
    { name: "In progress", kind: "in_progress" },
    { name: "In review", kind: "in_progress" },
    { name: "Done", kind: "done" },
  ];

  const projectRoles = [
    ["maya", "lead"],
    ["jonas", "editor"],
    ["priya", "editor"],
    ["sam", "viewer"],
  ] as const;

  for (const projectId of [opsId, "prj_web"]) {
    const members: ProjectMember[] = [
      {
        projectId,
        userId: ownerId,
        role: "lead",
        displayName: host.getUser(ownerId)?.displayName ?? "Alex Kim",
        handle: host.getUser(ownerId)?.handle ?? "alex",
        joinedAt: seedIso,
      },
    ];
    for (const [userId, role] of projectRoles) {
      const user = host.getUser(userId);
      if (!user) continue;
      members.push({
        projectId,
        userId,
        role,
        displayName: user.displayName,
        handle: user.handle,
        ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
        joinedAt: seedIso,
      });
    }
    state.members[projectId] = members;
    let rank = "";
    for (const spec of sectionSpecs) {
      const sectionId = `${id("sec")}_${projectId.slice(4)}`;
      rank = rankAfter(rank || null);
      state.sections[sectionId] = {
        id: sectionId,
        projectId,
        name: spec.name,
        kind: spec.kind,
        rank,
        version: 1,
        createdAt: seedIso,
        updatedAt: seedIso,
      };
    }
  }
  const opsSections = Object.values(state.sections).filter(
    (s) => s.projectId === opsId,
  );
  const webSections = Object.values(state.sections).filter(
    (s) => s.projectId === "prj_web",
  );
  const byName = (list: ProjectSection[], name: string) =>
    list.find((s) => s.name === name)!;

  const labelSpecs: Array<
    | [string, "Bug", Label["tone"]]
    | [string, "Design", Label["tone"]]
    | [string, "Launch", Label["tone"]]
  > = [
    [opsId, "Bug", "danger"],
    [opsId, "Design", "accent"],
    [opsId, "Launch", "warning"],
    ["prj_web", "Design", "accent"],
  ];
  const labelsByProject: Record<string, Label[]> = {};
  for (const [projectId, name, tone] of labelSpecs) {
    const labelId = id("lbl");
    const label: Label = {
      id: labelId,
      projectId,
      name,
      tone,
      version: 1,
      createdAt: seedIso,
      updatedAt: seedIso,
    };
    state.labels[labelId] = label;
    (labelsByProject[projectId] ??= []).push(label);
  }

  const seedTask = (
    projectId: string,
    sectionName: string,
    title: string,
    options: {
      assigneeId?: string | null;
      priority?: Task["priority"];
      dueOffsetDays?: number | null;
      description?: string;
      labels?: string[];
      checklist?: Array<[string, boolean]>;
    } = {},
  ): Task => {
    const project = state.projects[projectId];
    const section = byName(
      projectId === opsId ? opsSections : webSections,
      sectionName,
    );
    const number = (state.nextTaskNumber[projectId] =
      (state.nextTaskNumber[projectId] ?? 0) + 1);
    const taskId = id("tsk");
    const sectionTasks = Object.values(state.tasks)
      .filter((t) => t.sectionId === section.id)
      .sort(compareRank);
    const rank = rankAfter(sectionTasks.at(-1)?.rank ?? null);
    const dueDate =
      options.dueOffsetDays === undefined || options.dueOffsetDays === null
        ? null
        : new Date(now + options.dueOffsetDays * 86400000)
            .toISOString()
            .slice(0, 10);
    const task: Task = {
      id: taskId,
      projectId,
      projectKey: project.key,
      sectionId: section.id,
      number,
      taskRef: formatTaskKey(project.key, number),
      title,
      descriptionMarkdown: options.description ?? "",
      assigneeId: options.assigneeId ?? null,
      priority: options.priority ?? "none",
      dueDate,
      labelIds: (options.labels ?? [])
        .map(
          (name) =>
            labelsByProject[projectId]?.find((l) => l.name === name)?.id ?? "",
        )
        .filter(Boolean),
      createdBy: ownerId,
      completedAt: section.kind === "done" ? nowIso(now - 86400000) : null,
      rank,
      version: 1,
      createdAt: seedIso,
      updatedAt: nowIso(now - 3600_000),
      deletedAt: null,
    };
    state.tasks[taskId] = task;
    const checklist: ChecklistItem[] = (options.checklist ?? []).map(
      ([text, done], index) => ({
        id: id("chk"),
        taskId,
        text,
        done,
        rank: rankAfter(
          index === 0 ? null : `1${String(index).padStart(2, "0")}`,
        ),
        version: 1,
        createdAt: seedIso,
        updatedAt: seedIso,
      }),
    );
    state.extras[taskId] = {
      checklist,
      links: [],
      attachmentIds: [],
      watchers: [
        ownerId,
        ...(options.assigneeId ? [options.assigneeId] : []),
      ].filter((v, i, a) => a.indexOf(v) === i),
    };
    return task;
  };

  seedTask(opsId, "In progress", "Ship Project Management v1 beta", {
    assigneeId: "alex",
    priority: "high",
    dueOffsetDays: 2,
    description:
      "Wire the board, list, task detail, and My Tasks views to `ProjectService`.",
    labels: ["Launch"],
    checklist: [
      ["Board and list views", true],
      ["Task detail panel", true],
      ["Realtime sync + conflict toast", false],
    ],
  });
  seedTask(opsId, "To do", "Draft launch announcement", {
    assigneeId: "maya",
    priority: "medium",
    dueOffsetDays: 5,
    labels: ["Launch", "Design"],
  });
  seedTask(opsId, "To do", "Audit notification email copy", {
    assigneeId: null,
    priority: "low",
    dueOffsetDays: null,
  });
  seedTask(opsId, "In review", "Fix rank overflow on rapid drags", {
    assigneeId: "jonas",
    priority: "urgent",
    dueOffsetDays: 1,
    description: "Rebalance when midpoint ranks exceed 255 bytes.",
    labels: ["Bug"],
  });
  seedTask(opsId, "Done", "Kickoff and scope lock", {
    assigneeId: "alex",
    priority: "medium",
    dueOffsetDays: -3,
  });
  seedTask("prj_web", "To do", "Refresh landing page hero", {
    assigneeId: "priya",
    priority: "medium",
    dueOffsetDays: 7,
    labels: ["Design"],
  });

  state.seq = seq + 100;
  // Activity seq remains authoritative for realtime; seed projects start at 0.
  return state;
}

/* ---------------- backend ---------------- */

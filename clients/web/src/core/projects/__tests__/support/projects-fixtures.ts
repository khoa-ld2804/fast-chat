/* Reusable Project Management fixtures for pure core/projects tests. */
import {
  permissionsFor,
  type ProjectSection,
  type ProjectView,
  type Task,
} from "../../index.ts";

export function section(
  id: string,
  kind: ProjectSection["kind"],
  rank: string,
): ProjectSection {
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

export function task(
  id: string,
  sectionId: string,
  rank: string,
  overrides: Partial<Task> = {},
): Task {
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

export function makeView(): ProjectView {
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
    callerPermissions: permissionsFor({
      visibility: "workspace",
      role: "lead",
      isWorkspaceMember: true,
    }),
    sections: [section("s1", "todo", "V")],
    labels: [],
    members: [],
    activitySeq: 0,
  };
}

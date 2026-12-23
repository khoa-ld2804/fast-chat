import type { ProjectApi } from "../../../core/api/types";
import { createRemoteProjectTasksApi } from "./api-project-tasks";
import { rpc } from "./errors";
import {
  labelToneToProto,
  projectRoleToProto,
  projectVisibilityToProto,
  sectionKindToProto,
} from "./project-enums";
import {
  mapLabel,
  mapProject,
  mapProjectMember,
  mapProjectSection,
  mapProjectView,
} from "./project-mappers";
import { clients } from "./transport";

export function createRemoteProjectsApi(): ProjectApi {
  return {
    ...createRemoteProjectCoreApi(),
    ...createRemoteProjectTasksApi(),
  };
}

export function createRemoteProjectCoreApi(): Pick<
  ProjectApi,
  | "createProject"
  | "getProject"
  | "listProjects"
  | "updateProject"
  | "archiveProject"
  | "unarchiveProject"
  | "deleteProject"
  | "joinProject"
  | "listProjectMembers"
  | "setProjectMember"
  | "removeProjectMember"
  | "createSection"
  | "updateSection"
  | "moveSection"
  | "deleteSection"
  | "createLabel"
  | "updateLabel"
  | "deleteLabel"
> {
  return {
    async createProject(req) {
      const res = await rpc(() =>
        clients().projects.createProject({
          clientRequestId: req.clientRequestId,
          workspaceId: req.workspaceId,
          name: req.name,
          key: req.key ?? "",
          descriptionMarkdown: req.descriptionMarkdown ?? "",
          visibility: projectVisibilityToProto(req.visibility),
        }),
      );
      return mapProject(res);
    },
    async getProject(req) {
      const res = await rpc(() =>
        clients().projects.getProject({ projectId: req.projectId }),
      );
      return mapProjectView(res);
    },
    async listProjects(req) {
      const res = await rpc(() =>
        clients().projects.listProjects({
          workspaceId: req.workspaceId,
          includeArchived: req.includeArchived ?? false,
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        projects: res.projects.map(mapProject),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async updateProject(req) {
      const res = await rpc(() =>
        clients().projects.updateProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.descriptionMarkdown !== undefined
            ? { descriptionMarkdown: req.descriptionMarkdown }
            : {}),
          ...(req.visibility !== undefined
            ? { visibility: projectVisibilityToProto(req.visibility) }
            : {}),
          ...(req.leadId !== undefined ? { leadId: req.leadId } : {}),
        }),
      );
      return mapProject(res);
    },
    async archiveProject(req) {
      const res = await rpc(() =>
        clients().projects.archiveProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProject(res);
    },
    async unarchiveProject(req) {
      const res = await rpc(() =>
        clients().projects.unarchiveProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProject(res);
    },
    async deleteProject(req) {
      await rpc(() =>
        clients().projects.deleteProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          confirmKey: req.confirmKey,
        }),
      );
      return {};
    },
    async joinProject(req) {
      const res = await rpc(() =>
        clients().projects.joinProject({
          projectId: req.projectId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProjectMember(res);
    },
    async listProjectMembers(req) {
      const res = await rpc(() =>
        clients().projects.listProjectMembers({ projectId: req.projectId }),
      );
      return { members: res.members.map(mapProjectMember) };
    },
    async setProjectMember(req) {
      const res = await rpc(() =>
        clients().projects.setProjectMember({
          projectId: req.projectId,
          userId: req.userId,
          role: projectRoleToProto(req.role),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProjectMember(res);
    },
    async removeProjectMember(req) {
      await rpc(() =>
        clients().projects.removeProjectMember({
          projectId: req.projectId,
          userId: req.userId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return {};
    },
    async createSection(req) {
      const res = await rpc(() =>
        clients().projects.createSection({
          projectId: req.projectId,
          name: req.name,
          kind: sectionKindToProto(req.kind),
          afterSectionId: req.afterSectionId ?? "",
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProjectSection(res);
    },
    async updateSection(req) {
      const res = await rpc(() =>
        clients().projects.updateSection({
          sectionId: req.sectionId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.kind !== undefined
            ? { kind: sectionKindToProto(req.kind) }
            : {}),
        }),
      );
      return mapProjectSection(res);
    },
    async moveSection(req) {
      const res = await rpc(() =>
        clients().projects.moveSection({
          sectionId: req.sectionId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          afterSectionId: req.afterSectionId ?? "",
        }),
      );
      return mapProjectSection(res);
    },
    async deleteSection(req) {
      await rpc(() =>
        clients().projects.deleteSection({
          sectionId: req.sectionId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          targetSectionId: req.targetSectionId ?? "",
        }),
      );
      return {};
    },
    async createLabel(req) {
      const res = await rpc(() =>
        clients().projects.createLabel({
          projectId: req.projectId,
          name: req.name,
          tone: labelToneToProto(req.tone),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapLabel(res);
    },
    async updateLabel(req) {
      const res = await rpc(() =>
        clients().projects.updateLabel({
          labelId: req.labelId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.tone !== undefined
            ? { tone: labelToneToProto(req.tone) }
            : {}),
        }),
      );
      return mapLabel(res);
    },
    async deleteLabel(req) {
      await rpc(() =>
        clients().projects.deleteLabel({
          labelId: req.labelId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return {};
    },
  };
}

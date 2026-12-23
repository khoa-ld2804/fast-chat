/* Projects controller domain: workspace project list load/create/update/archive/delete, join, and member management. */
import { toProjectError } from "../../../core/projects/version.ts";
import type {
  CreateProjectRequest,
  Project,
  ProjectMember,
  SetProjectMemberRequest,
  UpdateProjectRequest,
} from "../../../core/projects/types.ts";
import type { ActionResult } from "./state.ts";
import { ProjectsControllerCore } from "./core.ts";

export abstract class ProjectsControllerDomain extends ProjectsControllerCore {
  async loadProjects(
    workspaceId: string = this.state.workspaceId,
    includeArchived: boolean = this.state.includeArchived,
  ): Promise<ActionResult<Project[]>> {
    this.patchLoading({ projects: true });
    try {
      const all: Project[] = [];
      let cursor: string | undefined;
      let guard = 0;
      do {
        const page = await this.api.projects.listProjects({
          workspaceId,
          includeArchived,
          ...(cursor ? { cursor } : {}),
          limit: 100,
        });
        all.push(...page.projects);
        cursor = page.nextCursor;
        guard += 1;
      } while (cursor && guard < 10);
      this.set({
        workspaceId,
        includeArchived,
        projects: all,
        status: this.state.activeProjectId ? this.state.status : "ready",
        error: null,
      });
      return { ok: true, data: all };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ projects: false });
    }
  }

  async createProject(
    input: Omit<CreateProjectRequest, "clientRequestId" | "workspaceId"> & {
      workspaceId?: string;
    },
  ): Promise<ActionResult<Project>> {
    try {
      const project = await this.api.projects.createProject({
        clientRequestId: this.nextRequestId("prj"),
        workspaceId: input.workspaceId ?? this.state.workspaceId,
        name: input.name,
        ...(input.key !== undefined ? { key: input.key } : {}),
        ...(input.descriptionMarkdown !== undefined
          ? { descriptionMarkdown: input.descriptionMarkdown }
          : {}),
        ...(input.visibility !== undefined
          ? { visibility: input.visibility }
          : {}),
      });
      this.set({
        projects: [
          project,
          ...this.state.projects.filter((p) => p.id !== project.id),
        ],
        error: null,
      });
      return { ok: true, data: project };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateProject(
    projectId: string,
    patch: Omit<
      UpdateProjectRequest,
      "projectId" | "baseVersion" | "clientRequestId"
    >,
    baseVersion?: number,
  ): Promise<ActionResult<Project>> {
    const version =
      baseVersion ??
      this.state.view?.project.version ??
      this.state.projects.find((p) => p.id === projectId)?.version;
    if (version === undefined) {
      return this.fail({ reason: "not_found", message: "Project not loaded" });
    }
    try {
      const project = await this.api.projects.updateProject({
        projectId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("prj"),
        ...patch,
      });
      this.applyProject(project);
      return { ok: true, data: project };
    } catch (error) {
      const result = this.fail<Project>(error, "project", projectId, version);
      if (toProjectError(error).reason === "version_conflict") {
        await this.refreshProject();
      }
      return result;
    }
  }

  async archiveProject(
    projectId: string,
    archive: boolean,
  ): Promise<ActionResult<Project>> {
    const version =
      this.state.view?.project.id === projectId
        ? this.state.view.project.version
        : this.state.projects.find((p) => p.id === projectId)?.version;
    if (version === undefined)
      return this.fail({ reason: "not_found", message: "Project not loaded" });
    try {
      const req = {
        projectId,
        baseVersion: version,
        clientRequestId: this.nextRequestId("prj"),
      };
      const project = archive
        ? await this.api.projects.archiveProject(req)
        : await this.api.projects.unarchiveProject(req);
      this.applyProject(project);
      return { ok: true, data: project };
    } catch (error) {
      const result = this.fail<Project>(error, "project", projectId, version);
      if (toProjectError(error).reason === "version_conflict")
        await this.refreshProject();
      return result;
    }
  }

  async deleteProject(
    projectId: string,
    confirmKey: string,
  ): Promise<ActionResult<Record<string, never>>> {
    const view =
      this.state.view?.project.id === projectId ? this.state.view : null;
    const project =
      view?.project ?? this.state.projects.find((p) => p.id === projectId);
    if (!project)
      return this.fail({ reason: "not_found", message: "Project not loaded" });
    try {
      const data = await this.api.projects.deleteProject({
        projectId,
        baseVersion: project.version,
        clientRequestId: this.nextRequestId("prj"),
        confirmKey,
      });
      this.unsubscribeRealtime?.();
      this.unsubscribeRealtime = null;
      this.sequencer = null;
      this.set({
        projects: this.state.projects.filter((p) => p.id !== projectId),
        activeProjectId:
          this.state.activeProjectId === projectId
            ? null
            : this.state.activeProjectId,
        view:
          this.state.view?.project.id === projectId ? null : this.state.view,
        tasks:
          this.state.view?.project.id === projectId ? [] : this.state.tasks,
        selectedTaskId:
          this.state.view?.project.id === projectId
            ? null
            : this.state.selectedTaskId,
        selectedTask:
          this.state.view?.project.id === projectId
            ? null
            : this.state.selectedTask,
        comments:
          this.state.view?.project.id === projectId ? [] : this.state.comments,
      });
      return { ok: true, data };
    } catch (error) {
      const result = this.fail<Record<string, never>>(
        error,
        "project",
        projectId,
        project.version,
      );
      if (toProjectError(error).reason === "version_conflict")
        await this.refreshProject();
      return result;
    }
  }

  async joinProject(projectId: string): Promise<ActionResult<ProjectMember>> {
    try {
      const member = await this.api.projects.joinProject({
        projectId,
        clientRequestId: this.nextRequestId("prj"),
      });
      const view = await this.api.projects.getProject({ projectId });
      if (this.state.activeProjectId === projectId) {
        this.set({ view, tasks: this.state.tasks });
      }
      return { ok: true, data: member };
    } catch (error) {
      return this.fail(error);
    }
  }

  async listMembers(projectId: string): Promise<ActionResult<ProjectMember[]>> {
    try {
      const res = await this.api.projects.listProjectMembers({ projectId });
      if (this.state.view?.project.id === projectId) {
        this.set({ view: { ...this.state.view, members: res.members } });
      }
      return { ok: true, data: res.members };
    } catch (error) {
      return this.fail(error);
    }
  }

  async setMember(
    projectId: string,
    input: Omit<SetProjectMemberRequest, "projectId" | "clientRequestId">,
  ): Promise<ActionResult<ProjectMember>> {
    try {
      const member = await this.api.projects.setProjectMember({
        projectId,
        userId: input.userId,
        role: input.role,
        clientRequestId: this.nextRequestId("prj"),
      });
      const view = this.state.view;
      if (view?.project.id === projectId) {
        const exists = view.members.some((m) => m.userId === member.userId);
        this.set({
          view: {
            ...view,
            members: exists
              ? view.members.map((m) =>
                  m.userId === member.userId ? member : m,
                )
              : [...view.members, member],
          },
        });
      }
      return { ok: true, data: member };
    } catch (error) {
      return this.fail(error);
    }
  }

  async removeMember(
    projectId: string,
    userId: string,
  ): Promise<ActionResult<Record<string, never>>> {
    try {
      const data = await this.api.projects.removeProjectMember({
        projectId,
        userId,
        clientRequestId: this.nextRequestId("prj"),
      });
      const view = this.state.view;
      if (view?.project.id === projectId) {
        this.set({
          view: {
            ...view,
            members: view.members.filter((m) => m.userId !== userId),
          },
        });
      }
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }
}

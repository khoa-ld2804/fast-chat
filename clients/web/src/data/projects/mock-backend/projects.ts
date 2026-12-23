/* Mock Projects domain: project CRUD, list, archive/unarchive, and delete. */
import type {
  ArchiveProjectRequest,
  CreateProjectRequest,
  DeleteProjectRequest,
  EmptyResponse,
  GetProjectRequest,
  ListProjectsRequest,
  ListProjectsResponse,
  Project,
  ProjectView,
  UpdateProjectRequest,
} from "../../../core/projects/types.ts";
import {
  DEFAULT_SECTION_NAMES,
  PROJECT_DESCRIPTION_MAX_BYTES,
  PROJECT_KEY_MAX,
  PROJECT_NAME_MAX,
  PROJECTS_PER_WORKSPACE_MAX,
} from "../../../core/projects/types.ts";
import { rankAfter } from "../../../core/projects/rank.ts";
import {
  deriveProjectKey,
  trimNfc,
  validateProjectDescription,
  validateProjectKey,
  validateProjectName,
  validateVisibility,
} from "../../../core/projects/validation.ts";
import {
  clampLimit,
  clone,
  invalid,
  notFound,
  parseCursorOffset,
  pmError,
} from "./helpers.ts";
import { MockProjectsCore } from "./core.ts";

export abstract class ProjectsDomain extends MockProjectsCore {
  /* ================= projects ================= */

  createProject(req: CreateProjectRequest): Project {
    const userId = this.caller();
    return this.idem("createProject", req.clientRequestId, () => {
      if (!this.host.isWorkspaceMember(req.workspaceId, userId)) {
        throw notFound("workspace_not_found", "Workspace not found");
      }
      const nameError = validateProjectName(req.name);
      if (nameError)
        throw invalid(
          "invalid_project_name",
          nameError,
          "name",
          PROJECT_NAME_MAX,
        );
      const description = req.descriptionMarkdown ?? "";
      const descError = validateProjectDescription(description);
      if (descError)
        throw invalid(
          "invalid_description",
          descError,
          "descriptionMarkdown",
          PROJECT_DESCRIPTION_MAX_BYTES,
        );
      const visibility = req.visibility ?? "workspace";
      const visError = validateVisibility(visibility);
      if (visError) throw invalid("invalid_visibility", visError, "visibility");

      const existing = Object.values(this.state.projects).filter(
        (p) => p.workspaceId === req.workspaceId && !p.deletedAt,
      );
      if (existing.length >= PROJECTS_PER_WORKSPACE_MAX) {
        throw pmError("project_limit_reached", "Project limit reached", {
          limit: PROJECTS_PER_WORKSPACE_MAX,
        });
      }
      let key: string;
      if (req.key && req.key.trim() !== "") {
        key = req.key.trim();
        const keyError = validateProjectKey(key);
        if (keyError)
          throw invalid(
            "invalid_project_key",
            keyError,
            "key",
            PROJECT_KEY_MAX,
          );
      } else {
        const base = deriveProjectKey(trimNfc(req.name));
        key = base;
        let suffix = 1;
        while (
          existing.some((p) => p.key.toUpperCase() === key.toUpperCase()) ||
          Object.values(this.state.projects).some(
            (p) =>
              p.workspaceId === req.workspaceId &&
              !p.deletedAt &&
              p.key.toUpperCase() === key.toUpperCase(),
          )
        ) {
          const digits = String(suffix).padStart(
            Math.max(1, 6 - base.length),
            "0",
          );
          key = `${base.slice(0, Math.max(1, 6 - digits.length))}${suffix}`;
          if (key.length > 6) key = key.slice(0, 6);
          suffix += 1;
          if (suffix > 999) {
            key = `P${String(suffix).padStart(5, "0")}`.slice(0, 6);
            break;
          }
          void digits;
        }
      }
      if (existing.some((p) => p.key.toUpperCase() === key.toUpperCase())) {
        throw pmError(
          "project_key_exists",
          "A project with this key already exists",
        );
      }
      const now = this.iso();
      const projectId = this.id("prj");
      const project: Project = {
        id: projectId,
        workspaceId: req.workspaceId,
        key,
        name: trimNfc(req.name),
        descriptionMarkdown: description,
        visibility,
        leadId: userId,
        status: "active",
        version: 1,
        activitySeq: 0,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      };
      this.state.projects[projectId] = project;
      const creator = this.host.getUser(userId);
      this.state.members[projectId] = [
        {
          projectId,
          userId,
          role: "lead",
          displayName: creator?.displayName ?? userId,
          handle: creator?.handle ?? userId,
          joinedAt: now,
          ...(creator?.avatarUrl ? { avatarUrl: creator.avatarUrl } : {}),
        },
      ];
      let lastRank: string | null = null;
      for (const spec of DEFAULT_SECTION_NAMES) {
        const sectionId = this.id("sec");
        lastRank = rankAfter(lastRank);
        this.state.sections[sectionId] = {
          id: sectionId,
          projectId,
          name: spec.name,
          kind: spec.kind,
          rank: lastRank,
          version: 1,
          createdAt: now,
          updatedAt: now,
        };
      }
      this.state.events[projectId] = [];
      this.state.nextTaskNumber[projectId] = 0;
      if (visibility === "private") {
        // creator already has access
      }
      this.commit();
      return this.projectView(project, userId);
    });
  }

  getProject(req: GetProjectRequest): ProjectView {
    const userId = this.caller();
    const access = this.projectAccess(req.projectId, userId);
    const project = access.project;
    const sections = this.sortedSections(project.id).map((s) =>
      this.sectionView(s),
    );
    const labels = Object.values(this.state.labels)
      .filter((l) => l.projectId === project.id)
      .map((l) => clone(l));
    const members = (this.state.members[project.id] ?? []).map((m) =>
      this.memberView(m),
    );
    const unread = Object.values(this.state.notifications).filter(
      (n) => n.userId === userId && n.projectId === project.id && !n.readAt,
    ).length;
    return {
      project: this.projectView(project, userId),
      callerPermissions: access.perms,
      sections,
      labels,
      members,
      activitySeq: project.activitySeq,
      unreadNotificationCount: unread,
    };
  }

  listProjects(req: ListProjectsRequest): ListProjectsResponse {
    const userId = this.caller();
    const limit = clampLimit(req.limit, 25, 100);
    const offset = parseCursorOffset(req.cursor);
    let projects = this.visibleProjects(userId)
      .filter((p) => p.workspaceId === req.workspaceId)
      .filter((p) => (req.includeArchived ? true : p.status === "active"));
    projects = projects.sort((a, b) => {
      if (a.updatedAt !== b.updatedAt)
        return a.updatedAt < b.updatedAt ? 1 : -1;
      return a.id < b.id ? -1 : 1;
    });
    const page = projects.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < projects.length
        ? `o:${offset + page.length}`
        : undefined;
    return {
      projects: page.map((p) => this.projectView(p, userId)),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  updateProject(req: UpdateProjectRequest): Project {
    const userId = this.caller();
    return this.idem("updateProject", req.clientRequestId, () => {
      const { project } = this.projectAccess(req.projectId, userId);
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (
        req.visibility !== undefined &&
        req.visibility !== project.visibility
      ) {
        this.requirePerm(project.id, userId, "deleteProject");
      } else {
        this.requirePerm(project.id, userId, "manageProject");
      }
      if (req.name !== undefined) {
        const err = validateProjectName(req.name);
        if (err)
          throw invalid("invalid_project_name", err, "name", PROJECT_NAME_MAX);
      }
      if (req.descriptionMarkdown !== undefined) {
        const err = validateProjectDescription(req.descriptionMarkdown);
        if (err)
          throw invalid(
            "invalid_description",
            err,
            "descriptionMarkdown",
            PROJECT_DESCRIPTION_MAX_BYTES,
          );
      }
      if (req.visibility !== undefined) {
        const err = validateVisibility(req.visibility);
        if (err) throw invalid("invalid_visibility", err, "visibility");
      }
      if (req.leadId !== undefined && req.leadId !== project.leadId) {
        const leadId = req.leadId;
        if (!this.host.isWorkspaceMember(project.workspaceId, leadId)) {
          throw invalid(
            "invalid_lead",
            "Lead must be a workspace member",
            "leadId",
          );
        }
        if (
          project.visibility === "private" &&
          !(this.state.members[project.id] ?? []).some(
            (m) => m.userId === leadId,
          )
        ) {
          throw invalid(
            "invalid_lead",
            "Lead must be a project member",
            "leadId",
          );
        }
        const members = (this.state.members[project.id] ??= []);
        const existing = members.find((m) => m.userId === leadId);
        if (existing) {
          existing.role = "lead";
        } else {
          members.push({ ...this.memberFor(project.id, leadId), role: "lead" });
        }
        const oldLead = members.find((m) => m.userId === project.leadId);
        if (oldLead && oldLead.role === "lead" && project.leadId !== leadId) {
          oldLead.role = "editor";
        }
        project.leadId = leadId;
        // Ensure at least one lead remains.
        if (!members.some((m) => m.role === "lead")) {
          const current = members.find((m) => m.userId === userId);
          if (current) current.role = "lead";
          else
            members.push({
              ...this.memberFor(project.id, userId),
              role: "lead",
            });
        }
      }
      if (req.name !== undefined) project.name = trimNfc(req.name);
      if (req.descriptionMarkdown !== undefined)
        project.descriptionMarkdown = req.descriptionMarkdown;
      if (req.visibility !== undefined) project.visibility = req.visibility;
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", {
        project: clone(this.projectView(project, userId)),
      });
      this.commit();
      return this.projectView(project, userId);
    });
  }

  archiveProject(req: ArchiveProjectRequest): Project {
    const userId = this.caller();
    return this.idem("archiveProject", req.clientRequestId, () => {
      const { project } = this.requirePerm(
        req.projectId,
        userId,
        "manageProject",
      );
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (project.status !== "archived") {
        project.status = "archived";
        project.archivedAt = this.iso();
        project.version += 1;
        project.updatedAt = project.archivedAt;
        this.emit(project, "project_updated", {
          project: this.projectView(project, userId),
        });
        this.commit();
      }
      return this.projectView(project, userId);
    });
  }

  unarchiveProject(req: ArchiveProjectRequest): Project {
    const userId = this.caller();
    return this.idem("unarchiveProject", req.clientRequestId, () => {
      const { project } = this.projectAccess(req.projectId, userId);
      const isLead =
        (this.state.members[project.id] ?? []).some(
          (m) => m.userId === userId && m.role === "lead",
        ) || this.host.isWorkspaceAdmin(project.workspaceId, userId);
      if (!isLead) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (project.status !== "active") {
        project.status = "active";
        project.archivedAt = undefined;
        project.version += 1;
        project.updatedAt = this.iso();
        this.emit(project, "project_updated", {
          project: this.projectView(project, userId),
        });
        this.commit();
      }
      return this.projectView(project, userId);
    });
  }

  deleteProject(req: DeleteProjectRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("deleteProject", req.clientRequestId, () => {
      const { project, perms } = this.requirePerm(
        req.projectId,
        userId,
        "deleteProject",
      );
      if (req.baseVersion !== project.version) {
        throw pmError("version_conflict", "Project changed on another device", {
          code: "failed_precondition",
          currentRevision: project.version,
        });
      }
      if (req.confirmKey !== project.key) {
        throw pmError(
          "invalid_confirm_key",
          "Type the project key to confirm",
          {
            field: "confirmKey",
          },
        );
      }
      if (project.deletedAt) return {};
      project.deletedAt = this.iso();
      project.updatedAt = project.deletedAt;
      project.version += 1;
      this.emit(project, "project_deleted", {
        project: this.projectView(project, userId),
      });
      const members = this.state.members[project.id] ?? [];
      if (project.visibility === "private") {
        for (const member of members) {
          this.host.publishUser(member.userId, {
            type: "project_access_changed",
            projectAccessChanged: {
              projectId: project.id,
              workspaceId: project.workspaceId,
              access: "revoked",
              reason: "project_deleted",
            },
          });
        }
      }
      void perms;
      this.commit();
      return {};
    });
  }
}

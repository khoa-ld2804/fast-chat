/* Mock Projects domain: project join and membership list/set/remove operations. */
import type {
  EmptyResponse,
  JoinProjectRequest,
  ListProjectMembersRequest,
  ListProjectMembersResponse,
  ProjectMember,
  RemoveProjectMemberRequest,
  SetProjectMemberRequest,
} from "../../../core/projects/types.ts";
import { PROJECT_MEMBERS_MAX } from "../../../core/projects/types.ts";
import { validateLeadRetention, type MembershipState } from "../../../core/projects/permissions.ts";
import { invalid, notFound, pmError } from "./helpers.ts";
import { ProjectsDomain } from "./projects.ts";

export abstract class ProjectMembersDomain extends ProjectsDomain {
  joinProject(req: JoinProjectRequest): ProjectMember {
    const userId = this.caller();
    return this.idem("joinProject", req.clientRequestId, () => {
      const project = this.state.projects[req.projectId];
      if (!project || project.deletedAt)
        throw notFound("project_not_found", "Project not found");
      // Join is only allowed on visible WORKSPACE projects.
      const access = this.projectAccess(req.projectId, userId);
      if (project.visibility !== "workspace" || project.status === "archived") {
        throw pmError("project_permission_denied", "Cannot join this project", {
          code: "permission_denied",
        });
      }
      const members = (this.state.members[project.id] ??= []);
      const existing = members.find((m) => m.userId === userId);
      if (existing) return this.memberView(existing);
      if (members.length >= PROJECT_MEMBERS_MAX) {
        throw pmError("member_limit_reached", "Member limit reached", {
          limit: PROJECT_MEMBERS_MAX,
        });
      }
      const member = this.memberFor(project.id, userId);
      member.role = "editor";
      members.push(member);
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", {
        project: this.projectView(project, userId),
      });
      this.host.publishUser(userId, {
        type: "project_access_changed",
        projectAccessChanged: {
          projectId: project.id,
          workspaceId: project.workspaceId,
          access: "granted",
          reason: "membership",
        },
      });
      void access;
      this.commit();
      return this.memberView(member);
    });
  }

  listProjectMembers(
    req: ListProjectMembersRequest,
  ): ListProjectMembersResponse {
    const userId = this.caller();
    this.projectAccess(req.projectId, userId);
    return {
      members: (this.state.members[req.projectId] ?? []).map((m) =>
        this.memberView(m),
      ),
    };
  }

  setProjectMember(req: SetProjectMemberRequest): ProjectMember {
    const userId = this.caller();
    return this.idem("setProjectMember", req.clientRequestId, () => {
      const access = this.requirePerm(req.projectId, userId, "manageMembers");
      const project = access.project;
      if (!["viewer", "editor", "lead"].includes(req.role)) {
        throw invalid("invalid_role", "Invalid project role", "role");
      }
      if (!this.host.isWorkspaceMember(project.workspaceId, req.userId)) {
        throw pmError("not_workspace_member", "User is not a workspace member");
      }
      if (
        project.visibility === "private" &&
        !this.host.isWorkspaceMember(project.workspaceId, req.userId)
      ) {
        throw pmError("not_workspace_member", "User is not a workspace member");
      }
      const members = (this.state.members[project.id] ??= []);
      const existing = members.find((m) => m.userId === req.userId);
      const membership: MembershipState[] = members.map((m) => ({
        userId: m.userId,
        role: m.role,
      }));
      const check = validateLeadRetention(
        membership,
        req.userId,
        req.role,
        access.isAdmin,
      );
      if (!check.ok)
        throw pmError(
          "last_lead_required",
          "At least one project lead is required",
        );
      if (members.length >= PROJECT_MEMBERS_MAX && !existing) {
        throw pmError("member_limit_reached", "Member limit reached", {
          limit: PROJECT_MEMBERS_MAX,
        });
      }
      let member: ProjectMember;
      const previousRole = existing?.role ?? null;
      if (existing) {
        existing.role = req.role;
        member = existing;
      } else {
        member = { ...this.memberFor(project.id, req.userId), role: req.role };
        members.push(member);
      }
      if (req.role === "lead" && project.leadId === req.userId) {
        // already lead
      } else if (
        previousRole === "lead" &&
        req.role !== "lead" &&
        project.leadId === req.userId
      ) {
        const nextLead =
          members.find((m) => m.role === "lead") ??
          members.find((m) => m.userId === userId);
        if (nextLead) project.leadId = nextLead.userId;
      }
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", {
        project: this.projectView(project, userId),
      });
      if (previousRole !== req.role) {
        this.host.publishUser(req.userId, {
          type: "project_access_changed",
          projectAccessChanged: {
            projectId: project.id,
            workspaceId: project.workspaceId,
            access: "granted",
            reason: "membership",
          },
        });
      }
      this.commit();
      return this.memberView(member);
    });
  }

  removeProjectMember(req: RemoveProjectMemberRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("removeProjectMember", req.clientRequestId, () => {
      const access = this.requirePerm(req.projectId, userId, "manageMembers");
      const project = access.project;
      const members = (this.state.members[project.id] ??= []);
      const target = members.find((m) => m.userId === req.userId);
      if (!target) return {};
      const membership: MembershipState[] = members.map((m) => ({
        userId: m.userId,
        role: m.role,
      }));
      const check = validateLeadRetention(
        membership,
        req.userId,
        null,
        access.isAdmin,
      );
      if (!check.ok)
        throw pmError(
          "last_lead_required",
          "At least one project lead is required",
        );
      this.state.members[project.id] = members.filter(
        (m) => m.userId !== req.userId,
      );
      if (project.leadId === req.userId) {
        const nextLead = this.state.members[project.id].find(
          (m) => m.role === "lead",
        );
        if (nextLead) project.leadId = nextLead.userId;
      }
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "project_updated", {
        project: this.projectView(project, userId),
      });
      if (project.visibility === "private") {
        this.host.publishUser(req.userId, {
          type: "project_access_changed",
          projectAccessChanged: {
            projectId: project.id,
            workspaceId: project.workspaceId,
            access: "revoked",
            reason: "membership",
          },
        });
      }
      this.commit();
      return {};
    });
  }
}

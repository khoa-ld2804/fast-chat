/* Project management RBAC helpers (docs/13 §4). Pure TS, no DOM/Qwik.
 * Effective permission = workspace role + project role + visibility. */
import type {
  CallerPermissions,
  ProjectRole,
  ProjectVisibility,
} from "./types.ts";

export type { CallerPermissions } from "./types.ts";

/** Wire bit values (proto ProjectPermissions enum): VIEW=1, EDIT=2,
 * MANAGE=4, DELETE=8, COMMENT_MODERATE=16, AUDIT=32, WATCH=64. */
export const PROTO_PERMISSIONS = {
  VIEW: 1,
  EDIT: 2,
  MANAGE: 4,
  DELETE: 8,
  COMMENT_MODERATE: 16,
  AUDIT: 32,
  WATCH: 64,
} as const;

/** Domain permission → wire bit. COMMENT is covered by EDIT (docs/proto). */
export const PERMISSION_BITS = {
  view: PROTO_PERMISSIONS.VIEW,
  editTasks: PROTO_PERMISSIONS.EDIT,
  comment: PROTO_PERMISSIONS.EDIT,
  manageSections: PROTO_PERMISSIONS.MANAGE,
  manageProject: PROTO_PERMISSIONS.MANAGE,
  manageMembers: PROTO_PERMISSIONS.MANAGE,
  deleteProject: PROTO_PERMISSIONS.DELETE,
  moderateComments: PROTO_PERMISSIONS.COMMENT_MODERATE,
  watch: PROTO_PERMISSIONS.WATCH,
  join: 0,
  readAudit: PROTO_PERMISSIONS.AUDIT,
} as const;

export const NO_PERMISSIONS: CallerPermissions = {
  view: false,
  editTasks: false,
  comment: false,
  manageSections: false,
  manageProject: false,
  manageMembers: false,
  deleteProject: false,
  moderateComments: false,
  watch: false,
  join: false,
  readAudit: false,
  isWorkspaceAdmin: false,
  role: null,
};

export const ALL_PROJECT_PERMISSIONS: CallerPermissions = {
  view: true,
  editTasks: true,
  comment: true,
  manageSections: true,
  manageProject: true,
  manageMembers: true,
  deleteProject: true,
  moderateComments: true,
  watch: true,
  join: false,
  readAudit: true,
  isWorkspaceAdmin: true,
  role: "lead",
};

export interface ProjectAccessContext {
  visibility: ProjectVisibility;
  /** Explicit project membership role, if any. */
  role?: ProjectRole | null;
  isWorkspaceMember: boolean;
  /** Workspace owner/admin. */
  isWorkspaceAdmin?: boolean;
  /** Archived projects are read-only for everyone. */
  archived?: boolean;
}

function memberRole(role: ProjectRole | null | undefined): Exclude<ProjectRole, "unspecified"> | null {
  return role === "viewer" || role === "editor" || role === "lead" ? role : null;
}

/**
 * Derive the caller's effective permissions for a project. Mirrors server
 * rules: workspace owners/admins act as implicit LEAD, workspace members can
 * read WORKSPACE projects as implicit viewers, PRIVATE projects require an
 * explicit membership row (or workspace admin). Archived projects are
 * read-only.
 */
export function permissionsFor(ctx: ProjectAccessContext): CallerPermissions {
  const isAdmin = ctx.isWorkspaceAdmin === true && ctx.isWorkspaceMember;
  const role = memberRole(ctx.role);
  const isMember = role !== null;
  const visible =
    ctx.isWorkspaceMember &&
    (ctx.visibility === "workspace" || isMember || isAdmin);
  if (!visible) return { ...NO_PERMISSIONS };

  const lead = isAdmin || role === "lead";
  const editor = lead || role === "editor";
  const canWrite = !ctx.archived;

  return {
    view: true,
    editTasks: canWrite && editor,
    // Commenting requires EDITOR/LEAD; implicit viewers and VIEWER members
    // must join (WORKSPACE) or be promoted first.
    comment: canWrite && editor,
    manageSections: canWrite && lead,
    manageProject: canWrite && lead,
    manageMembers: canWrite && lead,
    deleteProject: canWrite && lead,
    moderateComments: canWrite && lead,
    watch: true,
    join:
      canWrite &&
      !isMember &&
      ctx.visibility === "workspace" &&
      ctx.isWorkspaceMember,
    readAudit: isAdmin,
    isWorkspaceAdmin: isAdmin,
    role: isAdmin ? "lead" : role,
  };
}

/** Permissions when project visibility/role data is unavailable (deny by default). */
export function noPermissions(): CallerPermissions {
  return { ...NO_PERMISSIONS };
}

export function isProjectVisible(ctx: ProjectAccessContext): boolean {
  return permissionsFor(ctx).view;
}

export function canEditTask(perms: CallerPermissions | undefined | null): boolean {
  return perms?.editTasks === true;
}

export function canCommentOnTask(perms: CallerPermissions | undefined | null): boolean {
  return perms?.comment === true;
}

export function canManageSections(perms: CallerPermissions | undefined | null): boolean {
  return perms?.manageSections === true;
}

export function canManageProject(perms: CallerPermissions | undefined | null): boolean {
  return perms?.manageProject === true;
}

export function canManageMembers(perms: CallerPermissions | undefined | null): boolean {
  return perms?.manageMembers === true;
}

export function canDeleteProject(perms: CallerPermissions | undefined | null): boolean {
  return perms?.deleteProject === true;
}

export function canModerateComments(perms: CallerPermissions | undefined | null): boolean {
  return perms?.moderateComments === true;
}

export function canWatchTask(perms: CallerPermissions | undefined | null): boolean {
  return perms?.watch === true;
}

export function canJoinProject(perms: CallerPermissions | undefined | null): boolean {
  return perms?.join === true;
}

export function canReadAudit(perms: CallerPermissions | undefined | null): boolean {
  return perms?.readAudit === true;
}

export interface CommentPermissionContext {
  authorId: string;
  callerId: string;
  permissions: CallerPermissions | undefined | null;
  deleted?: boolean;
}

export function canEditComment(ctx: CommentPermissionContext): boolean {
  if (ctx.deleted) return false;
  return ctx.authorId === ctx.callerId && ctx.permissions?.comment === true;
}

export function canDeleteComment(ctx: CommentPermissionContext): boolean {
  if (ctx.deleted) return false;
  if (ctx.authorId === ctx.callerId) {
    return ctx.permissions?.comment === true || ctx.permissions?.moderateComments === true;
  }
  return ctx.permissions?.moderateComments === true;
}

/** Whether caller may self-join as EDITOR (WORKSPACE projects only). */
export function canSelfJoin(visibility: ProjectVisibility, perms?: CallerPermissions | null): boolean {
  return visibility === "workspace" && perms?.join === true;
}

/** Writable role for inviting/joining: workspace admins inherit LEAD. */
export function effectiveRole(
  role: ProjectRole | null | undefined,
  isWorkspaceAdmin = false,
): Exclude<ProjectRole, "unspecified"> | null {
  const normalized = memberRole(role);
  if (normalized) return normalized;
  return isWorkspaceAdmin ? "lead" : null;
}

export function roleAtLeast(
  role: ProjectRole | null | undefined,
  required: Exclude<ProjectRole, "unspecified">,
): boolean {
  const rank: Record<Exclude<ProjectRole, "unspecified">, number> = {
    viewer: 1,
    editor: 2,
    lead: 3,
  };
  const normalized = memberRole(role);
  return normalized !== null && rank[normalized] >= rank[required];
}

export interface MembershipState {
  userId: string;
  role: Exclude<ProjectRole, "unspecified">;
}

export type MembershipCheck = { ok: true } | { ok: false; reason: string };

/**
 * Validate a member removal/demotion: at least one LEAD must remain unless
 * the actor is a workspace admin (docs/13 §4).
 */
export function validateLeadRetention(
  members: readonly MembershipState[],
  targetUserId: string,
  nextRole: Exclude<ProjectRole, "unspecified"> | null,
  isWorkspaceAdmin = false,
): MembershipCheck {
  const target = members.find((m) => m.userId === targetUserId);
  const leads = members.filter((m) => m.role === "lead");
  const targetIsLead = target?.role === "lead";
  if (!targetIsLead) return { ok: true };
  const remainingLeads = leads.filter((m) => m.userId !== targetUserId).length;
  if (nextRole === "lead" || remainingLeads >= 1) return { ok: true };
  if (isWorkspaceAdmin) return { ok: true };
  return { ok: false, reason: "last_lead_required" };
}

/** Pack structured permissions into the proto ProjectPermissions bitmask. */
export function permissionBits(perms: CallerPermissions): number {
  let bits = 0;
  if (perms.view) bits |= PROTO_PERMISSIONS.VIEW;
  if (perms.editTasks || perms.comment) bits |= PROTO_PERMISSIONS.EDIT;
  if (perms.manageProject || perms.manageSections || perms.manageMembers) {
    bits |= PROTO_PERMISSIONS.MANAGE;
  }
  if (perms.deleteProject) bits |= PROTO_PERMISSIONS.DELETE;
  if (perms.moderateComments) bits |= PROTO_PERMISSIONS.COMMENT_MODERATE;
  if (perms.readAudit) bits |= PROTO_PERMISSIONS.AUDIT;
  if (perms.watch) bits |= PROTO_PERMISSIONS.WATCH;
  return bits;
}

export interface PermissionMaskContext {
  role?: ProjectRole | null;
  isWorkspaceAdmin?: boolean;
  join?: boolean;
  archived?: boolean;
}

/** Decode a proto ProjectPermissions bitmask into domain permissions. */
export function permissionsFromBits(
  bits: number,
  ctx: PermissionMaskContext | ProjectRole | null = {},
): CallerPermissions {
  const context: PermissionMaskContext =
    typeof ctx === "string" || ctx === null ? { role: ctx } : ctx;
  const has = (bit: number) => (bits & bit) !== 0;
  const role = memberRole(context.role);
  const isAdmin = context.isWorkspaceAdmin === true;
  const editable = has(PROTO_PERMISSIONS.EDIT) && !context.archived;
  const manageable = has(PROTO_PERMISSIONS.MANAGE) && !context.archived;
  return {
    view: has(PROTO_PERMISSIONS.VIEW),
    editTasks: editable,
    comment: editable,
    manageSections: manageable,
    manageProject: manageable,
    manageMembers: manageable,
    deleteProject: has(PROTO_PERMISSIONS.DELETE) && !context.archived,
    moderateComments: has(PROTO_PERMISSIONS.COMMENT_MODERATE) && !context.archived,
    watch: has(PROTO_PERMISSIONS.WATCH),
    join: context.join === true,
    readAudit: has(PROTO_PERMISSIONS.AUDIT) || isAdmin,
    isWorkspaceAdmin: isAdmin,
    role: isAdmin ? "lead" : role,
  };
}

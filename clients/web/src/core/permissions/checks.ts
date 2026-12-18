/* Pure permission checks, role gating and validation helpers. */
import { currentUser } from "../../lib/mock";
import { ASSIGNABLE_ROLE_IDS } from "./constants";
import type {
  OverrideValue,
  PermissionCheck,
  PermissionId,
  RoleId,
  WorkspaceGeneralDraft,
  WorkspaceGeneralErrors,
  WorkspaceGeneralSettings,
  WorkspaceMember,
  WorkspaceState,
  WorkspaceRole,
} from "./types";
import {
  DOMAIN_PATTERN,
  INVITE_CODE_PATTERN,
  isAssignableRole,
  isPermissionId,
} from "./validators";
/* ------------------------------------------------------------------ */
/* Permission checks                                                   */
/* ------------------------------------------------------------------ */

/** Owner always can; every other role reads its editable permission map. */
export function roleCan(state: WorkspaceState, role: RoleId, permission: PermissionId): boolean {
  if (!isPermissionId(permission)) return false;
  if (role === "owner") return true;
  return state.roles[role]?.permissions[permission] === true;
}

export function canEditWorkspace(state: WorkspaceState, role: RoleId): boolean {
  return roleCan(state, role, "workspace.edit");
}

export function canViewAudit(state: WorkspaceState, role: RoleId): boolean {
  return roleCan(state, role, "workspace.audit");
}

export function canChangeRoles(state: WorkspaceState, role: RoleId): boolean {
  return roleCan(state, role, "members.manage_roles");
}

export function isWorkspaceOwner(role: RoleId): boolean {
  return role === "owner";
}

/** Roles this preview role is allowed to assign to other members / invites. */
export function assignableRolesFor(actorRole: RoleId): WorkspaceRole[] {
  if (actorRole === "owner") return [...ASSIGNABLE_ROLE_IDS];
  if (actorRole === "admin") return ["moderator", "member", "guest"];
  return [];
}

/**
 * Roles this preview role may pick when inviting someone.
 * Owners: every non-owner role. Admins: Moderator/Member/Guest while
 * "Change member roles" is on, otherwise Member/Guest only.
 */
export function inviteRolesFor(state: WorkspaceState, actorRole: RoleId): WorkspaceRole[] {
  if (!roleCan(state, actorRole, "members.invite")) return [];
  if (actorRole === "owner") return [...ASSIGNABLE_ROLE_IDS];
  if (actorRole === "admin") {
    return roleCan(state, actorRole, "members.manage_roles")
      ? ["moderator", "member", "guest"]
      : ["member", "guest"];
  }
  return [];
}

/** Why `actorRole` can't edit `targetRole` (empty string means editing is allowed). */
export function roleEditBlockedReason(
  state: WorkspaceState,
  actorRole: RoleId,
  targetRole: RoleId,
): string {
  if (targetRole === "owner") {
    return "The Owner role is locked and always has every permission.";
  }
  if (!roleCan(state, actorRole, "members.manage_roles")) {
    if (actorRole === "admin") {
      return "The “Change member roles” permission is turned off for Admins.";
    }
    if (actorRole === "moderator") {
      return "Moderators can view roles, but only Owners and Admins can edit them.";
    }
    return "Your preview role can't edit roles or overrides. Switch to Owner or Admin to try it.";
  }
  if (actorRole === "owner") return "";
  if (actorRole === "admin") {
    return targetRole === "admin"
      ? "Only the workspace Owner can edit the Admin role."
      : "";
  }
  return "Only Owners and Admins can edit roles or overrides.";
}

export function canEditRole(state: WorkspaceState, actorRole: RoleId, targetRole: RoleId): boolean {
  return roleEditBlockedReason(state, actorRole, targetRole) === "";
}

/** Plain-language note about who can assign a role. */
export function roleAssignmentNote(role: RoleId): string {
  if (role === "owner") {
    return "There is exactly one Owner. Use Transfer ownership in Danger zone to change who owns the workspace.";
  }
  if (role === "admin") {
    return "Assigned by the workspace Owner only.";
  }
  return "Assigned by Owners and Admins from Members.";
}

/** True when the actor can open the permission editor at all (Owner/Admin gating). */
export function canManagePermissions(state: WorkspaceState, actorRole: RoleId): boolean {
  return actorRole === "owner" || (actorRole === "admin" && canChangeRoles(state, actorRole));
}

export function overrideKey(role: RoleId, targetId: string): string {
  return `${role}:${targetId}`;
}

export function getChannelOverride(
  state: WorkspaceState,
  role: RoleId,
  targetId: string,
): OverrideValue {
  return state.overrides[overrideKey(role, targetId)] ?? "inherit";
}

/** Resolve an override against the role's base permission (channels.access). */
export function effectivePermission(
  state: WorkspaceState,
  role: RoleId,
  permission: PermissionId,
  targetId?: string,
): boolean {
  if (role === "owner") return true;
  const base = roleCan(state, role, permission);
  if (permission !== "channels.access" || !targetId) return base;
  const override = getChannelOverride(state, role, targetId);
  if (override === "allow") return true;
  if (override === "deny") return false;
  return base;
}

/** Name recorded in the audit log for the previewed role. */
export function actorForRole(
  state: WorkspaceState,
  role: RoleId,
): { id: string; name: string } {
  const match =
    state.members.find((member) => member.role === role && member.id === currentUser.id) ??
    state.members.find((member) => member.role === role);
  return match
    ? { id: match.id, name: match.name }
    : { id: currentUser.id, name: currentUser.name };
}

/* ------------------------------------------------------------------ */
/* Guarded checks for member management                                */
/* ------------------------------------------------------------------ */

export function canChangeMemberRole(
  state: WorkspaceState,
  actorRole: RoleId,
  memberId: string,
  nextRole: RoleId,
): PermissionCheck {
  const member = state.members.find((item) => item.id === memberId);
  if (!member) return { ok: false, reason: "That member is no longer in the workspace." };
  if (member.role === "owner") {
    return {
      ok: false,
      reason: "The workspace Owner is locked. Transfer ownership in Danger zone before changing this role.",
    };
  }
  if (nextRole === "owner") {
    return { ok: false, reason: "Only one Owner is allowed. Use Transfer ownership in Danger zone." };
  }
  if (!isAssignableRole(nextRole)) {
    return { ok: false, reason: "Pick a role you're allowed to assign." };
  }
  if (!roleCan(state, actorRole, "members.manage_roles")) {
    if (actorRole === "admin") {
      return { ok: false, reason: "The “Change member roles” permission is turned off for Admins." };
    }
    if (actorRole === "moderator") {
      return { ok: false, reason: "Moderators can't change member roles." };
    }
    return { ok: false, reason: "Your preview role can't change member roles." };
  }
  if (actorRole === "owner") return { ok: true };
  if (actorRole === "admin") {
    if (member.role === "admin") {
      return { ok: false, reason: "Only the workspace Owner can change an Admin's role." };
    }
    if (nextRole === "admin") {
      return { ok: false, reason: "Only the workspace Owner can assign the Admin role." };
    }
    return { ok: true };
  }
  return { ok: false, reason: "Only Owners and Admins can change member roles." };
}

export function canRemoveMember(
  state: WorkspaceState,
  actorRole: RoleId,
  memberId: string,
): PermissionCheck {
  const member = state.members.find((item) => item.id === memberId);
  if (!member) return { ok: false, reason: "That member is no longer in the workspace." };
  return canRemoveMemberRecord(state, actorRole, member);
}

/** Row-friendly variant when the caller already holds the member record. */
export function canRemoveMemberRecord(
  state: WorkspaceState,
  actorRole: RoleId,
  member: WorkspaceMember,
): PermissionCheck {
  if (member.role === "owner") {
    return {
      ok: false,
      reason: "The workspace Owner can't be removed. Transfer ownership first.",
    };
  }
  if (!roleCan(state, actorRole, "members.remove")) {
    if (actorRole === "admin") {
      return { ok: false, reason: "The “Remove members” permission is turned off for Admins." };
    }
    if (actorRole === "moderator") {
      return { ok: false, reason: "Moderators can view members but can't remove them." };
    }
    return { ok: false, reason: "Your preview role can't remove members." };
  }
  if (actorRole === "owner") return { ok: true };
  if (actorRole === "admin") {
    if (member.role === "admin") {
      return { ok: false, reason: "Only the workspace Owner can remove an Admin." };
    }
    return { ok: true };
  }
  return { ok: false, reason: "Only Owners and Admins can remove members." };
}

/* ------------------------------------------------------------------ */
/* General settings                                                    */
/* ------------------------------------------------------------------ */

export const WORKSPACE_ICON_MAX = 2;

export function validateWorkspaceGeneral(draft: WorkspaceGeneralDraft): WorkspaceGeneralErrors {
  const errors: WorkspaceGeneralErrors = {};
  const name = draft.name.trim();
  if (name.length < 2) errors.name = "Use at least 2 characters.";
  else if (name.length > 48) errors.name = "Keep the name under 48 characters.";
  const iconLength = Array.from(draft.icon.trim()).length;
  if (iconLength < 1) {
    errors.icon = "Add a letter, initial or single emoji.";
  } else if (iconLength > WORKSPACE_ICON_MAX) {
    errors.icon = "Use 1–2 characters: a letter, initials or a single emoji.";
  }
  const domain = draft.domain.trim().toLowerCase();
  if (!DOMAIN_PATTERN.test(domain)) {
    errors.domain = "Use 3–24 lowercase letters, numbers or hyphens; start and end with a letter or number.";
  }
  const code = draft.inviteCode.trim().toUpperCase();
  if (!INVITE_CODE_PATTERN.test(code)) {
    errors.inviteCode = "Use 6–24 characters: letters, numbers or hyphens.";
  }
  return errors;
}

export function workspaceInviteLink(general: WorkspaceGeneralSettings): string {
  return `https://chat.preview/join/${general.inviteCode}`;
}

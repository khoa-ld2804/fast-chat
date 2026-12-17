/* State mutations: guarded, audited, and returning fresh state. */
import { OVERRIDE_LABELS, ROLE_LABELS, TARGET_BY_ID, permissionLabel } from "./constants";
import {
  actorForRole,
  canChangeMemberRole,
  canEditWorkspace,
  canRemoveMember,
  inviteRolesFor,
  overrideKey,
  roleCan,
  roleEditBlockedReason,
  validateWorkspaceGeneral,
} from "./checks";
import { cloneState } from "./seed";
import type {
  AuditKind,
  MutationResult,
  OverrideValue,
  PermissionId,
  RoleId,
  WorkspaceGeneralDraft,
  WorkspaceGeneralSettings,
  WorkspaceState,
  WorkspaceRole,
} from "./types";
import { EMAIL_PATTERN, isAssignableRole, isOverrideValue, isPermissionId } from "./validators";

function appendAudit(
  state: WorkspaceState,
  actor: { id: string; name: string },
  kind: AuditKind,
  action: string,
  target: string,
): void {
  const idNumber = Math.max(1, state.nextAuditId);
  state.nextAuditId = idNumber + 1;
  state.audit = [
    {
      id: `audit-${String(idNumber).padStart(2, "0")}`,
      actorId: actor.id,
      actor: actor.name,
      action,
      target,
      at: "Just now",
      kind,
    },
    ...state.audit,
  ].slice(0, 200);
}

export function updateWorkspaceGeneral(
  state: WorkspaceState,
  actorRole: RoleId,
  draft: WorkspaceGeneralDraft,
): MutationResult {
  if (!canEditWorkspace(state, actorRole)) {
    return {
      ok: false,
      state,
      error: "Only Owners and Admins with the “Edit workspace profile” permission can change workspace details.",
    };
  }
  const errors = validateWorkspaceGeneral(draft);
  const firstError = Object.values(errors).find(Boolean);
  if (firstError) return { ok: false, state, error: firstError };
  const general: WorkspaceGeneralSettings = {
    name: draft.name.trim(),
    icon: draft.icon.trim(),
    domain: draft.domain.trim().toLowerCase(),
    inviteCode: draft.inviteCode.trim().toUpperCase(),
  };
  if (
    general.name === state.general.name &&
    general.icon === state.general.icon &&
    general.domain === state.general.domain &&
    general.inviteCode === state.general.inviteCode
  ) {
    return { ok: true, state, changed: false };
  }
  const next = cloneState(state);
  next.general = general;
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "workspace",
    "Updated workspace profile",
    `${general.name} (${general.domain}.chat.preview)`,
  );
  return { ok: true, state: next, changed: true };
}

/* ------------------------------------------------------------------ */
/* Roles & permissions                                                 */
/* ------------------------------------------------------------------ */

export function setRolePermission(
  state: WorkspaceState,
  actorRole: RoleId,
  targetRole: RoleId,
  permission: PermissionId,
  allowed: boolean,
): MutationResult {
  if (targetRole === "owner") {
    return { ok: false, state, error: "The Owner role is locked and always has every permission." };
  }
  const blocked = roleEditBlockedReason(state, actorRole, targetRole);
  if (blocked) return { ok: false, state, error: blocked };
  if (!isPermissionId(permission)) {
    return { ok: false, state, error: "That permission doesn't exist." };
  }
  if (permission === "workspace.transfer") {
    return {
      ok: false,
      state,
      error: "Transferring ownership is always limited to the Owner. Use Danger zone to transfer it.",
    };
  }
  if (state.roles[targetRole].permissions[permission] === allowed) {
    return { ok: true, state, changed: false };
  }
  const next = cloneState(state);
  next.roles[targetRole].permissions[permission] = allowed;
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "permission",
    allowed ? "Enabled permission" : "Disabled permission",
    `${permissionLabel(permission)} (${ROLE_LABELS[targetRole]})`,
  );
  return { ok: true, state: next, changed: true };
}

export function setChannelOverride(
  state: WorkspaceState,
  actorRole: RoleId,
  targetRole: RoleId,
  targetId: string,
  value: OverrideValue,
): MutationResult {
  if (targetRole === "owner") {
    return { ok: false, state, error: "The Owner always has access to every channel." };
  }
  const blocked = roleEditBlockedReason(state, actorRole, targetRole);
  if (blocked) return { ok: false, state, error: blocked };
  if (!isAssignableRole(targetRole)) {
    return { ok: false, state, error: "Pick a role you're allowed to edit." };
  }
  const target = TARGET_BY_ID.get(targetId);
  if (!target) return { ok: false, state, error: "That channel or category doesn't exist." };
  if (!isOverrideValue(value)) return { ok: false, state, error: "Unknown override value." };
  const key = overrideKey(targetRole, targetId);
  const previous = state.overrides[key] ?? "inherit";
  if (previous === value) return { ok: true, state, changed: false };
  const next = cloneState(state);
  if (value === "inherit") delete next.overrides[key];
  else next.overrides[key] = value;
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "override",
    "Set channel override",
    `${ROLE_LABELS[targetRole]}, ${target.label}: ${OVERRIDE_LABELS[value]}`,
  );
  return { ok: true, state: next, changed: true };
}

/* ------------------------------------------------------------------ */
/* Members & invites                                                   */
/* ------------------------------------------------------------------ */

export function inviteMember(
  state: WorkspaceState,
  actorRole: RoleId,
  email: string,
  role: WorkspaceRole,
): MutationResult {
  if (!roleCan(state, actorRole, "members.invite")) {
    return {
      ok: false,
      state,
      error:
        actorRole === "admin"
          ? "The “Invite members” permission is turned off for Admins."
          : "Your preview role can't invite members.",
    };
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return { ok: false, state, error: "Enter a valid email address, like name@studio.example." };
  }
  if (!isAssignableRole(role)) {
    return { ok: false, state, error: "Pick a role you're allowed to assign." };
  }
  if (!inviteRolesFor(state, actorRole).includes(role)) {
    return {
      ok: false,
      state,
      error:
        role === "admin"
          ? "Only the workspace Owner can invite someone as Admin."
          : role === "moderator" && actorRole === "admin"
            ? "Inviting someone as Moderator needs the “Change member roles” permission. Turn it on or invite as Member or Guest."
            : "Pick a role you're allowed to assign.",
    };
  }
  if (state.invites.some((invite) => invite.email === normalizedEmail)) {
    return { ok: false, state, error: "That email already has a pending invite." };
  }
  const next = cloneState(state);
  const id = `invite-${Date.now().toString(36)}-${next.invites.length + 1}`;
  next.invites = [
    {
      id,
      email: normalizedEmail,
      role,
      invitedBy: actorForRole(state, actorRole).name,
      at: "Just now",
    },
    ...next.invites,
  ];
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "member",
    "Invited member",
    `${normalizedEmail} as ${ROLE_LABELS[role]}`,
  );
  return { ok: true, state: next, changed: true };
}

export function revokeInvite(
  state: WorkspaceState,
  actorRole: RoleId,
  inviteId: string,
): MutationResult {
  if (!roleCan(state, actorRole, "members.invite")) {
    return {
      ok: false,
      state,
      error:
        actorRole === "admin"
          ? "The “Invite members” permission is turned off for Admins."
          : "Your preview role can't revoke invites.",
    };
  }
  const invite = state.invites.find((item) => item.id === inviteId);
  if (!invite) return { ok: false, state, error: "That invite was already removed." };
  const next = cloneState(state);
  next.invites = next.invites.filter((item) => item.id !== inviteId);
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "member",
    "Revoked invite",
    `${invite.email} (${ROLE_LABELS[invite.role]})`,
  );
  return { ok: true, state: next, changed: true };
}

export function setMemberRole(
  state: WorkspaceState,
  actorRole: RoleId,
  memberId: string,
  nextRole: RoleId,
): MutationResult {
  const check = canChangeMemberRole(state, actorRole, memberId, nextRole);
  if (!check.ok) return { ok: false, state, error: check.reason };
  const member = state.members.find((item) => item.id === memberId);
  if (!member) return { ok: false, state, error: "That member is no longer in the workspace." };
  if (member.role === nextRole) return { ok: true, state, changed: false };
  if (!isAssignableRole(nextRole)) {
    return { ok: false, state, error: "Pick a role you're allowed to assign." };
  }
  const next = cloneState(state);
  const target = next.members.find((item) => item.id === memberId);
  if (!target) return { ok: false, state, error: "That member is no longer in the workspace." };
  const previousRole = target.role;
  target.role = nextRole;
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "role",
    "Changed member role",
    `${member.name}: ${ROLE_LABELS[previousRole]} to ${ROLE_LABELS[nextRole]}`,
  );
  return { ok: true, state: next, changed: true };
}

export function removeMember(
  state: WorkspaceState,
  actorRole: RoleId,
  memberId: string,
): MutationResult {
  const check = canRemoveMember(state, actorRole, memberId);
  if (!check.ok) return { ok: false, state, error: check.reason };
  const member = state.members.find((item) => item.id === memberId);
  if (!member) return { ok: false, state, error: "That member is no longer in the workspace." };
  const next = cloneState(state);
  next.members = next.members.filter((item) => item.id !== memberId);
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "member",
    "Removed member",
    `${member.name} (was ${ROLE_LABELS[member.role]})`,
  );
  return { ok: true, state: next, changed: true };
}

/* ------------------------------------------------------------------ */
/* Danger zone (mock-only)                                             */
/* ------------------------------------------------------------------ */

export function transferOwnership(
  state: WorkspaceState,
  actorRole: RoleId,
  targetMemberId: string,
): MutationResult {
  if (actorRole !== "owner") {
    return { ok: false, state, error: "Only the workspace Owner can transfer ownership." };
  }
  if (!roleCan(state, actorRole, "workspace.transfer")) {
    return { ok: false, state, error: "Only the workspace Owner can transfer ownership." };
  }
  const target = state.members.find((item) => item.id === targetMemberId);
  if (!target) return { ok: false, state, error: "Pick a member to become the new Owner." };
  if (target.role === "owner") {
    return { ok: false, state, error: "That member is already the Owner." };
  }
  const currentOwner = state.members.find((item) => item.role === "owner");
  if (!currentOwner) {
    return { ok: false, state, error: "No current Owner was found. Reset the preview to recover." };
  }
  const next = cloneState(state);
  const nextTarget = next.members.find((item) => item.id === targetMemberId);
  const nextOwner = next.members.find((item) => item.id === currentOwner.id);
  if (!nextTarget || !nextOwner) {
    return { ok: false, state, error: "Those members are no longer in the workspace." };
  }
  nextTarget.role = "owner";
  nextOwner.role = "admin";
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "ownership",
    "Transferred ownership",
    `${target.name} is now Owner, ${currentOwner.name} is now Admin`,
  );
  return { ok: true, state: next, changed: true };
}

export function requestDeleteWorkspace(
  state: WorkspaceState,
  actorRole: RoleId,
  confirmation: string,
): MutationResult {
  if (actorRole !== "owner") {
    return { ok: false, state, error: "Only the workspace Owner can delete the workspace." };
  }
  if (confirmation.trim() !== state.general.name) {
    return {
      ok: false,
      state,
      error: "Type the workspace name exactly to confirm deletion.",
    };
  }
  const next = cloneState(state);
  appendAudit(
    next,
    actorForRole(state, actorRole),
    "danger",
    "Requested workspace deletion",
    `${state.general.name} (preview only, nothing was deleted)`,
  );
  return { ok: true, state: next, changed: true };
}

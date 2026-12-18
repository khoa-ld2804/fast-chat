/* Role, override and permission constants (semantic labels shared by UI + checks). */
import { mockOverrideTargets, mockPermissionGroups } from "../../lib/mock";
import type { OverrideValue, PermissionId, RoleId, WorkspaceRole } from "./types";

export const ROLE_IDS: readonly RoleId[] = ["owner", "admin", "moderator", "member", "guest"];
export const ASSIGNABLE_ROLE_IDS: readonly WorkspaceRole[] = ["admin", "moderator", "member", "guest"];
export const ROLE_LABELS: Record<RoleId, string> = {
  owner: "Owner",
  admin: "Admin",
  moderator: "Moderator",
  member: "Member",
  guest: "Guest",
};

export const OVERRIDE_VALUES: readonly OverrideValue[] = ["inherit", "allow", "deny"];
export const OVERRIDE_LABELS: Record<OverrideValue, string> = {
  inherit: "Inherit",
  allow: "Allow",
  deny: "Deny",
};

export const ALL_PERMISSION_IDS: readonly PermissionId[] = mockPermissionGroups.flatMap((group) =>
  group.permissions.map((permission) => permission.id),
);

const PERMISSION_LABELS = new Map<PermissionId, string>(
  mockPermissionGroups.flatMap((group) =>
    group.permissions.map((permission) => [permission.id, permission.label] as const),
  ),
);

export const TARGET_BY_ID = new Map(mockOverrideTargets.map((target) => [target.id, target]));

export function permissionLabel(id: PermissionId): string {
  return PERMISSION_LABELS.get(id) ?? id;
}

export function roleLabel(role: RoleId): string {
  return ROLE_LABELS[role] ?? role;
}

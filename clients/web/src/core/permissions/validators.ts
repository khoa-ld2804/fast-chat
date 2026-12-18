/* Small runtime type guards and validation patterns. */
import type { OverrideValue, PermissionId, RoleId, WorkspaceRole } from "./types";
import { ALL_PERMISSION_IDS, ASSIGNABLE_ROLE_IDS, OVERRIDE_VALUES, ROLE_IDS } from "./constants";

const ROLE_ID_SET = new Set<string>(ROLE_IDS);
const ASSIGNABLE_ROLE_SET = new Set<string>(ASSIGNABLE_ROLE_IDS);
const OVERRIDE_VALUE_SET = new Set<string>(OVERRIDE_VALUES);
const PERMISSION_ID_SET = new Set<string>(ALL_PERMISSION_IDS);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isRoleId(value: unknown): value is RoleId {
  return typeof value === "string" && ROLE_ID_SET.has(value);
}

export function isAssignableRole(value: unknown): value is WorkspaceRole {
  return typeof value === "string" && ASSIGNABLE_ROLE_SET.has(value);
}

export function isOverrideValue(value: unknown): value is OverrideValue {
  return typeof value === "string" && OVERRIDE_VALUE_SET.has(value);
}

export function isPermissionId(value: unknown): value is PermissionId {
  return typeof value === "string" && PERMISSION_ID_SET.has(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/;
export const INVITE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{4,22}[A-Z0-9]$/;

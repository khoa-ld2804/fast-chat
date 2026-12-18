/* Deterministic workspace defaults, cloning and normalization (SSR-safe). */
import {
  mockAuditLog,
  mockChannelOverrides,
  mockRoles,
  mockWorkspace,
  mockWorkspaceInvites,
  mockWorkspaceMembers,
} from "../../lib/mock";
import { ALL_PERMISSION_IDS, ROLE_IDS, ROLE_LABELS, TARGET_BY_ID } from "./constants";
import type {
  AuditEntry,
  AuditKind,
  OverrideValue,
  PermissionId,
  RoleDefinition,
  RoleId,
  WorkspaceGeneralSettings,
  WorkspaceInvite,
  WorkspaceMember,
  WorkspaceState,
} from "./types";
import {
  DOMAIN_PATTERN,
  EMAIL_PATTERN,
  INVITE_CODE_PATTERN,
  isAssignableRole,
  isNonEmptyString,
  isOverrideValue,
  isRecord,
  isRoleId,
} from "./validators";

/** Fresh deep copy of roles with the Owner always granted every permission. */
function cloneRoles(source: Record<RoleId, RoleDefinition>): Record<RoleId, RoleDefinition> {
  const next = {} as Record<RoleId, RoleDefinition>;
  for (const id of ROLE_IDS) {
    const role = source[id] ?? mockRoles[id];
    const permissions = {} as Record<PermissionId, boolean>;
    for (const perm of ALL_PERMISSION_IDS) {
      permissions[perm] = id === "owner" ? true : role.permissions[perm] === true;
    }
    next[id] = {
      id,
      label: ROLE_LABELS[id],
      summary: role.summary,
      tone: role.tone,
      locked: id === "owner",
      permissions,
    };
  }
  return next;
}

export function cloneState(state: WorkspaceState): WorkspaceState {
  return {
    general: { ...state.general },
    members: state.members.map((member) => ({ ...member })),
    invites: state.invites.map((invite) => ({ ...invite })),
    roles: cloneRoles(state.roles),
    overrides: { ...state.overrides },
    audit: state.audit.map((entry) => ({ ...entry })),
    nextAuditId: state.nextAuditId,
  };
}

/** Deterministic fresh defaults — safe during SSR. */
export function createDefaultWorkspaceState(): WorkspaceState {
  const roles = cloneRoles(mockRoles);
  return {
    general: { ...mockWorkspace },
    members: mockWorkspaceMembers.map((member) => ({ ...member })),
    invites: mockWorkspaceInvites.map((invite) => ({ ...invite })),
    roles,
    overrides: { ...mockChannelOverrides },
    audit: mockAuditLog.map((entry) => ({ ...entry })),
    nextAuditId: 7,
  };
}

function normalizeGeneral(raw: unknown): WorkspaceGeneralSettings {
  const fallback = mockWorkspace;
  if (!isRecord(raw)) return { ...fallback };
  const name = isNonEmptyString(raw.name) ? raw.name.trim().slice(0, 48) : fallback.name;
  const icon = isNonEmptyString(raw.icon) ? raw.icon.trim().slice(0, 8) : fallback.icon;
  const domainRaw = typeof raw.domain === "string" ? raw.domain.trim().toLowerCase() : "";
  const domain = DOMAIN_PATTERN.test(domainRaw) ? domainRaw : fallback.domain;
  const codeRaw = typeof raw.inviteCode === "string" ? raw.inviteCode.trim().toUpperCase() : "";
  const inviteCode = INVITE_CODE_PATTERN.test(codeRaw) ? codeRaw : fallback.inviteCode;
  return { name: name.length >= 2 ? name : fallback.name, icon, domain, inviteCode };
}

function normalizeRoles(raw: unknown): Record<RoleId, RoleDefinition> {
  const defaults = cloneRoles(mockRoles);
  if (!isRecord(raw)) return defaults;
  for (const id of ROLE_IDS) {
    if (id === "owner") continue;
    const savedRole = raw[id];
    if (!isRecord(savedRole) || !isRecord(savedRole.permissions)) continue;
    for (const perm of ALL_PERMISSION_IDS) {
      const value = savedRole.permissions[perm];
      if (typeof value === "boolean") defaults[id].permissions[perm] = value;
    }
    // Ownership transfer is owner-only regardless of saved preview data.
    defaults[id].permissions["workspace.transfer"] = false;
  }
  // Metadata always comes from the mock definitions.
  for (const id of ROLE_IDS) {
    defaults[id].locked = id === "owner";
    defaults[id].label = ROLE_LABELS[id];
    defaults[id].summary = mockRoles[id].summary;
    defaults[id].tone = mockRoles[id].tone;
  }
  return defaults;
}

function normalizeMembers(raw: unknown): WorkspaceMember[] {
  if (!Array.isArray(raw)) return mockWorkspaceMembers.map((member) => ({ ...member }));
  const byId = new Map(mockWorkspaceMembers.map((member) => [member.id, member]));
  const seen = new Set<string>();
  const saved: { base: WorkspaceMember; role: RoleId }[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    const base = byId.get(item.id);
    if (!base || seen.has(item.id)) continue;
    seen.add(item.id);
    const role = isRoleId(item.role) ? item.role : base.role;
    saved.push({ base, role });
  }
  if (saved.length === 0) return mockWorkspaceMembers.map((member) => ({ ...member }));
  const owners = saved.filter((entry) => entry.role === "owner");
  // Exactly one Owner: keep the saved owner if valid, otherwise promote the
  // current owner from the defaults (falling back to the first member).
  const ownerId =
    owners.length === 1
      ? owners[0].base.id
      : owners.length > 1
        ? (owners.find((entry) => entry.base.id === "alex") ?? owners[0]).base.id
        : (saved.find((entry) => entry.base.id === "alex") ?? saved[0]).base.id;
  return saved.map(({ base, role }) => ({
    ...base,
    role: base.id === ownerId ? "owner" : role === "owner" ? (base.role === "admin" ? "admin" : "member") : role,
  }));
}

function normalizeInvites(raw: unknown): WorkspaceInvite[] {
  if (!Array.isArray(raw)) return mockWorkspaceInvites.map((invite) => ({ ...invite }));
  const invites: WorkspaceInvite[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (!isNonEmptyString(item.email) || !EMAIL_PATTERN.test(item.email)) continue;
    if (!isAssignableRole(item.role)) continue;
    if (typeof item.id !== "string" || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    invites.push({
      id: item.id,
      email: item.email.trim().toLowerCase(),
      role: item.role,
      invitedBy: isNonEmptyString(item.invitedBy) ? item.invitedBy : "Unknown",
      at: isNonEmptyString(item.at) ? item.at : "Pending",
    });
    if (invites.length >= 50) break;
  }
  return invites;
}

function normalizeOverrides(raw: unknown): Record<string, OverrideValue> {
  if (!isRecord(raw)) return { ...mockChannelOverrides };
  const next: Record<string, OverrideValue> = {};
  for (const [key, value] of Object.entries(raw)) {
    const [role, targetId] = key.split(":");
    if (!isAssignableRole(role) || !targetId || !TARGET_BY_ID.has(targetId)) continue;
    if (!isOverrideValue(value) || value === "inherit") continue;
    next[`${role}:${targetId}`] = value;
  }
  return next;
}

function normalizeAudit(raw: unknown): { audit: AuditEntry[]; nextAuditId: number } {
  if (!Array.isArray(raw)) {
    return { audit: mockAuditLog.map((entry) => ({ ...entry })), nextAuditId: 7 };
  }
  const audit: AuditEntry[] = [];
  let maxId = 0;
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (!isNonEmptyString(item.id) || !isNonEmptyString(item.actor) || !isNonEmptyString(item.action)) {
      continue;
    }
    if (typeof item.kind !== "string") continue;
    const match = /^audit-(\d+)$/.exec(item.id);
    if (match) maxId = Math.max(maxId, Number(match[1]));
    audit.push({
      id: item.id,
      actorId: typeof item.actorId === "string" ? item.actorId : "unknown",
      actor: item.actor,
      action: item.action,
      target: typeof item.target === "string" ? item.target : "",
      at: isNonEmptyString(item.at) ? item.at : "Just now",
      kind: item.kind as AuditKind,
    });
    if (audit.length >= 200) break;
  }
  return { audit, nextAuditId: maxId + 1 };
}

/** Accept any unknown value (e.g. parsed JSON or an event detail) and return a valid state. */
export function normalizeWorkspaceState(raw: unknown): WorkspaceState {
  if (!isRecord(raw)) return createDefaultWorkspaceState();
  const roles = normalizeRoles(raw.roles);
  const { audit, nextAuditId } = normalizeAudit(raw.audit);
  const rawNext = typeof raw.nextAuditId === "number" && Number.isFinite(raw.nextAuditId)
    ? Math.floor(raw.nextAuditId)
    : 0;
  return {
    general: normalizeGeneral(raw.general),
    members: normalizeMembers(raw.members),
    invites: normalizeInvites(raw.invites),
    roles,
    overrides: normalizeOverrides(raw.overrides),
    audit,
    nextAuditId: Math.max(1, nextAuditId, rawNext),
  };
}

export function parseWorkspaceState(raw: string | null): WorkspaceState {
  if (!raw) return createDefaultWorkspaceState();
  try {
    return normalizeWorkspaceState(JSON.parse(raw) as unknown);
  } catch {
    return createDefaultWorkspaceState();
  }
}

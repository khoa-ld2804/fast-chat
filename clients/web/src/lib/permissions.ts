/* Workspace roles, permissions and persisted preview state.
 * Pure data + store helpers; components live in components/settings/workspace.
 * SSR-safe: localStorage/window are only touched inside browser guards.
 */
import { isBrowser, useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import {
  currentUser,
  mockAuditLog,
  mockChannelOverrides,
  mockOverrideTargets,
  mockPermissionGroups,
  mockRoles,
  mockWorkspace,
  mockWorkspaceInvites,
  mockWorkspaceMembers,
} from "./mock";

/* ------------------------------------------------------------------ */
/* Types (mock.ts imports these back as type-only imports)             */
/* ------------------------------------------------------------------ */

export type RoleId = "owner" | "admin" | "moderator" | "member" | "guest";
/** Every role except the locked Owner. */
export type WorkspaceRole = Exclude<RoleId, "owner">;
export type RoleTone = "accent" | "success" | "warning" | "neutral";
export type MemberPresence = "online" | "idle" | "dnd" | "offline";

export type PermissionGroupId =
  | "general"
  | "membership"
  | "channels"
  | "messages"
  | "voice"
  | "moderation";

export type PermissionId =
  | "workspace.edit"
  | "workspace.invite_link"
  | "workspace.audit"
  | "workspace.transfer"
  | "members.view"
  | "members.invite"
  | "members.manage_roles"
  | "members.remove"
  | "channels.access"
  | "channels.create"
  | "channels.manage"
  | "channels.overrides"
  | "messages.send"
  | "messages.attach"
  | "messages.pin"
  | "messages.mention_all"
  | "messages.delete_any"
  | "voice.join"
  | "voice.speak"
  | "voice.mute_others"
  | "voice.manage_rooms"
  | "moderation.reports"
  | "moderation.timeout"
  | "moderation.kick"
  | "moderation.ban";

export interface PermissionMeta {
  id: PermissionId;
  label: string;
  description: string;
}

export interface PermissionGroup {
  id: PermissionGroupId;
  label: string;
  description: string;
  permissions: PermissionMeta[];
}

export interface RoleDefinition {
  id: RoleId;
  label: string;
  summary: string;
  tone: RoleTone;
  locked: boolean;
  permissions: Record<PermissionId, boolean>;
}

export interface WorkspaceGeneralSettings {
  name: string;
  icon: string;
  domain: string;
  inviteCode: string;
}

export interface WorkspaceMember {
  id: string;
  name: string;
  handle: string;
  title?: string;
  presence: MemberPresence;
  role: RoleId;
  joinedAt: string;
}

export interface WorkspaceInvite {
  id: string;
  email: string;
  role: WorkspaceRole;
  invitedBy: string;
  at: string;
}

export type OverrideValue = "inherit" | "allow" | "deny";
export type OverrideTargetKind = "channel" | "voice" | "category";

export interface ChannelOverrideTarget {
  id: string;
  label: string;
  kind: OverrideTargetKind;
}

export type AuditKind =
  | "workspace"
  | "member"
  | "role"
  | "permission"
  | "override"
  | "ownership"
  | "danger";

export interface AuditEntry {
  id: string;
  actorId: string;
  actor: string;
  action: string;
  target: string;
  at: string;
  kind: AuditKind;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const WORKSPACE_STORAGE_KEY = "chat.workspace.v1";
export const WORKSPACE_EVENT = "chat:workspace-change";
export const PREVIEW_ROLE_STORAGE_KEY = "chat.preview.role";
export const PREVIEW_ROLE_EVENT = "chat:preview-role-change";

export const DEFAULT_PREVIEW_ROLE: RoleId = "owner";
export const OWNER_ROLE_ID: RoleId = "owner";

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

const TARGET_BY_ID = new Map(mockOverrideTargets.map((target) => [target.id, target]));

export function permissionLabel(id: PermissionId): string {
  return PERMISSION_LABELS.get(id) ?? id;
}

export function roleLabel(role: RoleId): string {
  return ROLE_LABELS[role] ?? role;
}

/* ------------------------------------------------------------------ */
/* State shape                                                         */
/* ------------------------------------------------------------------ */

export interface WorkspaceState {
  general: WorkspaceGeneralSettings;
  members: WorkspaceMember[];
  invites: WorkspaceInvite[];
  roles: Record<RoleId, RoleDefinition>;
  /** Keyed by `${role}:${targetId}`; absent means Inherit. */
  overrides: Record<string, OverrideValue>;
  /** Newest first. */
  audit: AuditEntry[];
  nextAuditId: number;
}

export interface MutationResult {
  ok: boolean;
  state: WorkspaceState;
  error?: string;
  /** True when the mutation succeeded and changed state. */
  changed?: boolean;
}

export interface PermissionCheck {
  ok: boolean;
  reason?: string;
}

export interface WorkspaceGeneralDraft {
  name: string;
  icon: string;
  domain: string;
  inviteCode: string;
}

export type WorkspaceGeneralErrors = Partial<Record<keyof WorkspaceGeneralDraft, string>>;

/* ------------------------------------------------------------------ */
/* Small validators                                                    */
/* ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isRoleId(value: unknown): value is RoleId {
  return typeof value === "string" && (ROLE_IDS as readonly string[]).includes(value);
}

export function isAssignableRole(value: unknown): value is WorkspaceRole {
  return typeof value === "string" && (ASSIGNABLE_ROLE_IDS as readonly string[]).includes(value);
}

function isOverrideValue(value: unknown): value is OverrideValue {
  return typeof value === "string" && (OVERRIDE_VALUES as readonly string[]).includes(value);
}

function isPermissionId(value: unknown): value is PermissionId {
  return typeof value === "string" && (ALL_PERMISSION_IDS as readonly string[]).includes(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/;
const INVITE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{4,22}[A-Z0-9]$/;

/* ------------------------------------------------------------------ */
/* Defaults, cloning, normalization                                    */
/* ------------------------------------------------------------------ */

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

function cloneState(state: WorkspaceState): WorkspaceState {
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
  const domain = DOMAIN_PATTERN.test(domainRaw)
    ? domainRaw
    : typeof raw.domain === "string" && raw.domain.trim().length > 0
      ? fallback.domain
      : fallback.domain;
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
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (!isNonEmptyString(item.email) || !EMAIL_PATTERN.test(item.email)) continue;
    if (!isAssignableRole(item.role)) continue;
    if (typeof item.id !== "string" || invites.some((invite) => invite.id === item.id)) continue;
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

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

export function loadWorkspaceState(): WorkspaceState {
  if (!isBrowser) return createDefaultWorkspaceState();
  try {
    return parseWorkspaceState(localStorage.getItem(WORKSPACE_STORAGE_KEY));
  } catch {
    return createDefaultWorkspaceState();
  }
}

/** Persist and notify every mounted workspace panel in this tab. */
export function saveWorkspaceState(state: WorkspaceState): WorkspaceState {
  const normalized = normalizeWorkspaceState(state);
  if (!isBrowser) return normalized;
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* Storage can be unavailable; the live state still updates in this tab. */
  }
  window.dispatchEvent(
    new CustomEvent<WorkspaceState>(WORKSPACE_EVENT, { detail: normalized }),
  );
  return normalized;
}

/** Clear stored workspace edits and restore deterministic defaults. */
export function resetWorkspaceState(): WorkspaceState {
  const fresh = createDefaultWorkspaceState();
  if (!isBrowser) return fresh;
  try {
    localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  } catch {
    /* Ignore unavailable storage. */
  }
  window.dispatchEvent(new CustomEvent<WorkspaceState>(WORKSPACE_EVENT, { detail: fresh }));
  return fresh;
}

export function parsePreviewRole(raw: string | null): RoleId {
  return isRoleId(raw) ? raw : DEFAULT_PREVIEW_ROLE;
}

export function loadPreviewRole(): RoleId {
  if (!isBrowser) return DEFAULT_PREVIEW_ROLE;
  try {
    return parsePreviewRole(localStorage.getItem(PREVIEW_ROLE_STORAGE_KEY));
  } catch {
    return DEFAULT_PREVIEW_ROLE;
  }
}

export function savePreviewRole(role: RoleId): void {
  if (!isBrowser) return;
  try {
    localStorage.setItem(PREVIEW_ROLE_STORAGE_KEY, role);
  } catch {
    /* Ignore unavailable storage. */
  }
  window.dispatchEvent(new CustomEvent<RoleId>(PREVIEW_ROLE_EVENT, { detail: role }));
}

/* ------------------------------------------------------------------ */
/* Reactive hooks (SSR default → hydrated from localStorage)           */
/* ------------------------------------------------------------------ */

/** Reactive workspace state shared by all panels via events + storage. */
export function useWorkspaceState(): Signal<WorkspaceState> {
  const state = useSignal<WorkspaceState>(createDefaultWorkspaceState());
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: WorkspaceState) => {
      state.value = next ?? loadWorkspaceState();
    };
    sync();
    const onState = (event: Event) => {
      sync(normalizeWorkspaceState((event as CustomEvent<unknown>).detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== WORKSPACE_STORAGE_KEY) return;
      state.value = parseWorkspaceState(event.newValue);
    };
    window.addEventListener(WORKSPACE_EVENT, onState);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(WORKSPACE_EVENT, onState);
      window.removeEventListener("storage", onStorage);
    });
  });
  return state;
}

/** Reactive "Preview as" role; defaults to Owner so SSR renders the full editor. */
export function usePreviewRole(): Signal<RoleId> {
  const role = useSignal<RoleId>(DEFAULT_PREVIEW_ROLE);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: RoleId) => {
      role.value = next ?? loadPreviewRole();
    };
    sync();
    const onRole = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      role.value = isRoleId(detail) ? detail : DEFAULT_PREVIEW_ROLE;
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PREVIEW_ROLE_STORAGE_KEY) return;
      role.value = parsePreviewRole(event.newValue);
    };
    window.addEventListener(PREVIEW_ROLE_EVENT, onRole);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(PREVIEW_ROLE_EVENT, onRole);
      window.removeEventListener("storage", onStorage);
    });
  });
  return role;
}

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

function overrideKey(role: RoleId, targetId: string): string {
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
/* Audit helpers                                                       */
/* ------------------------------------------------------------------ */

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

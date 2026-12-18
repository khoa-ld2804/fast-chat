/* Workspace roles, permissions and persisted preview state — shared types. */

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

/* Preview workspace fixtures (current user, workspace, members, roles, targets, audit). */
import type {
  AuditEntry,
  ChannelOverrideTarget,
  OverrideValue,
  PermissionGroup,
  PermissionId,
  RoleDefinition,
  RoleId,
  RoleTone,
  WorkspaceGeneralSettings,
  WorkspaceInvite,
  WorkspaceMember,
  MemberPresence,
} from "~/core/permissions";

export interface PreviewCurrentUser {
  id: string;
  name: string;
  handle: string;
  initials: string;
  color: string;
  presence: MemberPresence;
  role?: string;
}

export const currentUser: PreviewCurrentUser = {
  id: "alex",
  name: "Alex Kim",
  handle: "alex",
  initials: "AK",
  color: "#3b5bdb",
  presence: "online",
  role: "Design lead",
};

export const mockWorkspace: WorkspaceGeneralSettings = {
  name: "Chat Studio",
  icon: "C",
  domain: "chat-studio",
  inviteCode: "7F3A-K9Q2",
};

export const mockWorkspaceMembers: WorkspaceMember[] = [
  {
    id: "alex",
    name: "Alex Kim",
    handle: "alex",
    title: "Design lead",
    presence: "online",
    role: "owner",
    joinedAt: "Dec 1, 2026",
  },
  {
    id: "maya",
    name: "Maya Chen",
    handle: "maya",
    title: "Design systems",
    presence: "online",
    role: "admin",
    joinedAt: "Dec 1, 2026",
  },
  {
    id: "jonas",
    name: "Jonas Berg",
    handle: "jonas",
    title: "Staff engineer",
    presence: "online",
    role: "moderator",
    joinedAt: "Dec 2, 2026",
  },
  {
    id: "priya",
    name: "Priya Nair",
    handle: "priya",
    title: "Product manager",
    presence: "idle",
    role: "member",
    joinedAt: "Dec 3, 2026",
  },
  {
    id: "theo",
    name: "Theo Lindqvist",
    handle: "theo",
    title: "Frontend",
    presence: "online",
    role: "member",
    joinedAt: "Dec 4, 2026",
  },
  {
    id: "sofia",
    name: "Sofia Almeida",
    handle: "sofia",
    title: "Motion design",
    presence: "dnd",
    role: "member",
    joinedAt: "Dec 5, 2026",
  },
  {
    id: "daniel",
    name: "Daniel Okafor",
    handle: "daniel",
    title: "Platform",
    presence: "offline",
    role: "member",
    joinedAt: "Dec 8, 2026",
  },
  {
    id: "lena",
    name: "Lena Fischer",
    handle: "lena",
    title: "Quality",
    presence: "online",
    role: "moderator",
    joinedAt: "Dec 9, 2026",
  },
  {
    id: "marcus",
    name: "Marcus Webb",
    handle: "marcus",
    title: "Infrastructure",
    presence: "offline",
    role: "member",
    joinedAt: "Dec 10, 2026",
  },
  {
    id: "ines",
    name: "Inés Duarte",
    handle: "ines",
    title: "Research",
    presence: "online",
    role: "member",
    joinedAt: "Dec 11, 2026",
  },
  {
    id: "kenji",
    name: "Kenji Sato",
    handle: "kenji",
    title: "iOS",
    presence: "dnd",
    role: "guest",
    joinedAt: "Dec 12, 2026",
  },
  {
    id: "ada",
    name: "Ada Nowak",
    handle: "ada",
    title: "Documentation",
    presence: "idle",
    role: "guest",
    joinedAt: "Dec 15, 2026",
  },
];

export const mockWorkspaceInvites: WorkspaceInvite[] = [
  {
    id: "invite-01",
    email: "ravi@studio.example",
    role: "member",
    invitedBy: "Maya Chen",
    at: "Yesterday, 14:05",
  },
  {
    id: "invite-02",
    email: "nora@partner.example",
    role: "guest",
    invitedBy: "Alex Kim",
    at: "Mon, 09:30",
  },
];

export const mockPermissionGroups: PermissionGroup[] = [
  {
    id: "general",
    label: "General",
    description: "Workspace profile, invites and visibility into activity.",
    permissions: [
      {
        id: "workspace.edit",
        label: "Edit workspace profile",
        description: "Change the workspace name, icon, domain and invite link.",
      },
      {
        id: "workspace.invite_link",
        label: "Share invite link",
        description: "Copy and share the workspace invite link with new people.",
      },
      {
        id: "workspace.audit",
        label: "View audit log",
        description: "Open the workspace activity log of role, member and settings changes.",
      },
      {
        id: "workspace.transfer",
        label: "Transfer ownership",
        description: "Hand workspace ownership to another member. Owner-only.",
      },
    ],
  },
  {
    id: "membership",
    label: "Membership",
    description: "Who can see the member list and manage people.",
    permissions: [
      {
        id: "members.view",
        label: "View members",
        description: "See the member directory, roles and pending invites.",
      },
      {
        id: "members.invite",
        label: "Invite members",
        description: "Send mock invites to new people and revoke pending invites.",
      },
      {
        id: "members.manage_roles",
        label: "Change member roles",
        description: "Assign roles such as Moderator, Member or Guest to other members.",
      },
      {
        id: "members.remove",
        label: "Remove members",
        description: "Remove a non-owner member from the workspace.",
      },
    ],
  },
  {
    id: "channels",
    label: "Channels",
    description: "Access, creation and organization of text channels and categories.",
    permissions: [
      {
        id: "channels.access",
        label: "View channels",
        description: "Open channels the role has access to. Channel overrides can allow or deny specific ones.",
      },
      {
        id: "channels.create",
        label: "Create channels",
        description: "Add new text or voice channels to the workspace.",
      },
      {
        id: "channels.manage",
        label: "Manage channels",
        description: "Rename, reorder or archive channels and categories.",
      },
      {
        id: "channels.overrides",
        label: "Manage channel overrides",
        description: "Set per-channel Inherit, Allow or Deny rules for roles.",
      },
    ],
  },
  {
    id: "messages",
    label: "Messages",
    description: "Sending, pinning and moderating conversation content.",
    permissions: [
      {
        id: "messages.send",
        label: "Send messages",
        description: "Post messages and start threads in channels they can view.",
      },
      {
        id: "messages.attach",
        label: "Attach files",
        description: "Upload images, files and voice notes.",
      },
      {
        id: "messages.pin",
        label: "Pin messages",
        description: "Pin or unpin messages in a channel.",
      },
      {
        id: "messages.mention_all",
        label: "Mention everyone",
        description: "Use @everyone and @here notifications.",
      },
      {
        id: "messages.delete_any",
        label: "Delete any message",
        description: "Remove messages written by other people.",
      },
    ],
  },
  {
    id: "voice",
    label: "Voice",
    description: "Joining voice rooms and controlling who can speak.",
    permissions: [
      {
        id: "voice.join",
        label: "Join voice rooms",
        description: "Connect to voice channels they can view.",
      },
      {
        id: "voice.speak",
        label: "Speak",
        description: "Turn on their microphone in a voice room.",
      },
      {
        id: "voice.mute_others",
        label: "Mute others",
        description: "Server-mute or deafen other participants in a voice room.",
      },
      {
        id: "voice.manage_rooms",
        label: "Manage voice rooms",
        description: "Rename or lock voice rooms and move participants between them.",
      },
    ],
  },
  {
    id: "moderation",
    label: "Moderation",
    description: "Keeping the workspace safe for everyone.",
    permissions: [
      {
        id: "moderation.reports",
        label: "Review reports",
        description: "See reported messages and resolve moderation reports.",
      },
      {
        id: "moderation.timeout",
        label: "Timeout members",
        description: "Temporarily stop a member from sending messages or speaking.",
      },
      {
        id: "moderation.kick",
        label: "Kick members",
        description: "Remove a member from the workspace; they can be invited again.",
      },
      {
        id: "moderation.ban",
        label: "Ban members",
        description: "Block someone from rejoining the workspace.",
      },
    ],
  },
];

const ALL_PERMISSIONS: PermissionId[] = mockPermissionGroups.flatMap((group) =>
  group.permissions.map((permission) => permission.id),
);

function grant(...ids: PermissionId[]): Record<PermissionId, boolean> {
  const allowed = new Set<PermissionId>(ids);
  const result = {} as Record<PermissionId, boolean>;
  for (const id of ALL_PERMISSIONS) result[id] = allowed.has(id);
  return result;
}

const roleMeta: Record<RoleId, { label: string; summary: string; tone: RoleTone; locked: boolean }> = {
  owner: {
    label: "Owner",
    summary:
      "Full control of the workspace, including ownership transfer and deletion. There is exactly one Owner.",
    tone: "accent",
    locked: true,
  },
  admin: {
    label: "Admin",
    summary:
      "Runs the workspace day to day: members, roles, channels and moderation. Can't transfer ownership or delete the workspace.",
    tone: "success",
    locked: false,
  },
  moderator: {
    label: "Moderator",
    summary:
      "Keeps conversations healthy: reviews reports, times out members and can view the audit log. No member or role management by default.",
    tone: "warning",
    locked: false,
  },
  member: {
    label: "Member",
    summary:
      "Everyday access: reads channels, sends messages and joins voice. Channel overrides fine-tune access per channel.",
    tone: "neutral",
    locked: false,
  },
  guest: {
    label: "Guest",
    summary:
      "Limited access. Channel overrides decide which channels a Guest can open; everything else inherits from the role.",
    tone: "neutral",
    locked: false,
  },
};

export const mockRoles: Record<RoleId, RoleDefinition> = {
  owner: {
    id: "owner",
    ...roleMeta.owner,
    permissions: grant(...ALL_PERMISSIONS),
  },
  admin: {
    id: "admin",
    ...roleMeta.admin,
    permissions: grant(
      "workspace.edit",
      "workspace.invite_link",
      "workspace.audit",
      "members.view",
      "members.invite",
      "members.manage_roles",
      "members.remove",
      "channels.access",
      "channels.create",
      "channels.manage",
      "channels.overrides",
      "messages.send",
      "messages.attach",
      "messages.pin",
      "messages.mention_all",
      "messages.delete_any",
      "voice.join",
      "voice.speak",
      "voice.mute_others",
      "voice.manage_rooms",
      "moderation.reports",
      "moderation.timeout",
      "moderation.kick",
      "moderation.ban",
    ),
  },
  moderator: {
    id: "moderator",
    ...roleMeta.moderator,
    permissions: grant(
      "workspace.invite_link",
      "workspace.audit",
      "members.view",
      "channels.access",
      "messages.send",
      "messages.attach",
      "messages.pin",
      "messages.mention_all",
      "messages.delete_any",
      "voice.join",
      "voice.speak",
      "voice.mute_others",
      "moderation.reports",
      "moderation.timeout",
      "moderation.kick",
    ),
  },
  member: {
    id: "member",
    ...roleMeta.member,
    permissions: grant(
      "workspace.invite_link",
      "members.view",
      "channels.access",
      "messages.send",
      "messages.attach",
      "messages.pin",
      "voice.join",
      "voice.speak",
    ),
  },
  guest: {
    id: "guest",
    ...roleMeta.guest,
    permissions: grant("channels.access", "messages.send", "voice.join"),
  },
};

export const mockOverrideTargets: ChannelOverrideTarget[] = [
  { id: "announcements", label: "#announcements", kind: "channel" },
  { id: "general", label: "#general", kind: "channel" },
  { id: "design", label: "#design", kind: "channel" },
  { id: "critique", label: "#critique", kind: "channel" },
  { id: "engineering", label: "#engineering", kind: "channel" },
  { id: "backend", label: "#backend", kind: "channel" },
  { id: "design-critique", label: "design critique", kind: "voice" },
  { id: "daily-standup", label: "daily standup", kind: "voice" },
  { id: "info", label: "Information", kind: "category" },
  { id: "design-cat", label: "Design", kind: "category" },
  { id: "engineering-cat", label: "Engineering", kind: "category" },
];

export const mockChannelOverrides: Record<string, OverrideValue> = {
  "guest:announcements": "allow",
  "guest:general": "deny",
  "guest:design": "deny",
  "guest:engineering": "deny",
};

export const mockAuditLog: AuditEntry[] = [
  {
    id: "audit-06",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Updated workspace profile",
    target: "Chat Studio (chat-studio.chat.preview)",
    at: "Today, 09:12",
    kind: "workspace",
  },
  {
    id: "audit-05",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Changed member role",
    target: "Lena Fischer: Member to Moderator",
    at: "Yesterday, 16:40",
    kind: "role",
  },
  {
    id: "audit-04",
    actorId: "maya",
    actor: "Maya Chen",
    action: "Invited member",
    target: "nora@partner.example as Guest",
    at: "Yesterday, 14:05",
    kind: "member",
  },
  {
    id: "audit-03",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Set channel override",
    target: "Guest, #engineering: Deny",
    at: "Mon, 11:20",
    kind: "override",
  },
  {
    id: "audit-02",
    actorId: "jonas",
    actor: "Jonas Berg",
    action: "Disabled permission",
    target: "Attach files (Guest)",
    at: "Mon, 09:48",
    kind: "permission",
  },
  {
    id: "audit-01",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Created workspace",
    target: "Chat Studio",
    at: "Dec 1, 10:00",
    kind: "workspace",
  },
];

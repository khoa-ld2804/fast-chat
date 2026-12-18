/* Pure guarded workspace directory operations: switch, create, rename, delete,
 * general settings, channels, DMs and member-access projection. */
import { users as mockUsers } from "../../lib/mock";
import {
  createDefaultWorkspaceState,
  normalizeWorkspaceState,
} from "../permissions/seed";
import type { WorkspaceGeneralSettings, WorkspaceState } from "../permissions/types";
import {
  DEFAULT_OWNER_ID,
  WORKSPACE_SCHEMA,
} from "./constants";
import { cloneWorkspaceDirectory, cloneWorkspaceChannel } from "./seed";
import type {
  CreateChannelInput,
  CreateWorkspaceInput,
  OpenDirectMessageInput,
  WorkspaceChannel,
  WorkspaceChannelGroup,
  WorkspaceDirectory,
  WorkspaceGeneralPatch,
  WorkspaceGeneralResult,
  WorkspaceOpResult,
  WorkspaceRecord,
} from "./types";
import {
  defaultChannelCategory,
  domainFromWorkspaceName,
  generateInviteCode,
  initialsForWorkspaceName,
  isInviteCode,
  isWorkspaceDomain,
  normalizeChannelName,
  normalizeInviteCode,
  normalizeWorkspaceName,
  resolveChannelKind,
  slugifyWorkspaceId,
  toneForWorkspaceId,
  uniqueWorkspaceDomain,
  validateChannelName,
  validateChannelTopic,
  validateWorkspaceGeneralDraft,
  validateWorkspaceIcon,
  validateWorkspaceName,
} from "./validators";

const ALL_USER_IDS: readonly string[] = mockUsers.map((user) => user.id);

function nowIso(): string {
  return new Date().toISOString();
}

/* ------------------------------------------------------------------ */
/* Read helpers                                                        */
/* ------------------------------------------------------------------ */

export function findWorkspace(
  directory: WorkspaceDirectory,
  workspaceId: string,
): WorkspaceRecord | undefined {
  return directory.workspaces.find((workspace) => workspace.id === workspaceId);
}

export function activeWorkspace(directory: WorkspaceDirectory): WorkspaceRecord {
  return (
    findWorkspace(directory, directory.activeWorkspaceId) ??
    directory.workspaces[0] ?? {
      id: "chat",
      name: "Chat Studio",
      initials: "C",
      tone: "accent",
      domain: "chat-studio",
      inviteCode: "7F3A-K9Q2",
      ownerId: DEFAULT_OWNER_ID,
      createdAt: "2026-11-20T09:00:00.000Z",
    }
  );
}

export function workspaceChannels(
  directory: WorkspaceDirectory,
  workspaceId: string,
): WorkspaceChannel[] {
  return directory.channels.filter((channel) => channel.workspaceId === workspaceId);
}

/** Group channels by category preserving insertion order; channels keep their order. */
export function groupWorkspaceChannels(channels: readonly WorkspaceChannel[]): WorkspaceChannelGroup[] {
  const groups: WorkspaceChannelGroup[] = [];
  const byLabel = new Map<string, WorkspaceChannelGroup>();
  for (const channel of channels) {
    const label = channel.category.trim() || defaultChannelCategory(channel.kind);
    let group = byLabel.get(label);
    if (!group) {
      group = {
        id: `channel-group-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        label,
        channels: [],
      };
      byLabel.set(label, group);
      groups.push(group);
    }
    group.channels.push(cloneWorkspaceChannel(channel));
  }
  return groups;
}

export function findChannel(
  directory: WorkspaceDirectory,
  channelId: string,
): WorkspaceChannel | undefined {
  return directory.channels.find((channel) => channel.id === channelId);
}

export function workspaceGeneral(record: WorkspaceRecord): WorkspaceGeneralSettings {
  return {
    name: record.name,
    icon: record.initials,
    domain: record.domain,
    inviteCode: record.inviteCode,
  };
}

/** Project a workspace identity into the permissions/member state for that workspace. */
export function createWorkspaceAccessState(
  record: WorkspaceRecord,
  source?: WorkspaceState,
): WorkspaceState {
  const base = source ? normalizeWorkspaceState(source) : createDefaultWorkspaceState();
  const members = base.members.some((member) => member.id === record.ownerId)
    ? base.members
    : base.members.map((member, index) =>
        index === 0 ? { ...member, id: record.ownerId, role: "owner" as const } : member,
      );
  return normalizeWorkspaceState({
    ...base,
    general: workspaceGeneral(record),
    members,
  });
}

/* ------------------------------------------------------------------ */
/* Operations                                                          */
/* ------------------------------------------------------------------ */

export function selectWorkspace(
  directory: WorkspaceDirectory,
  workspaceId: string,
): WorkspaceOpResult {
  const workspace = findWorkspace(directory, workspaceId);
  if (!workspace) {
    return { ok: false, directory, error: "That workspace no longer exists." };
  }
  if (directory.activeWorkspaceId === workspaceId) {
    return { ok: true, directory, changed: false, workspace };
  }
  return {
    ok: true,
    directory: { ...cloneWorkspaceDirectory(directory), activeWorkspaceId: workspaceId },
    changed: true,
    workspace,
  };
}

function uniqueWorkspaceId(directory: WorkspaceDirectory, name: string, explicitId?: string): string | null {
  const existing = new Set(directory.workspaces.map((workspace) => workspace.id));
  if (explicitId !== undefined && explicitId.trim() !== "") {
    const id = slugifyWorkspaceId(explicitId);
    if (!id || existing.has(id)) return null;
    return id;
  }
  const base = slugifyWorkspaceId(name, "workspace");
  let candidate = base;
  let suffix = 2;
  while (existing.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function initialWorkspaceChannels(
  workspace: WorkspaceRecord,
  memberIds: readonly string[],
  createdAt: string,
): WorkspaceChannel[] {
  return [
    {
      id: `${workspace.id}-general`,
      workspaceId: workspace.id,
      name: "general",
      kind: "text",
      topic: "Workspace-wide discussion",
      category: "Channels",
      memberIds: [...memberIds],
      createdBy: workspace.ownerId,
      createdAt,
    },
  ];
}

export function createWorkspace(
  directory: WorkspaceDirectory,
  input: CreateWorkspaceInput,
): WorkspaceOpResult {
  const nameError = validateWorkspaceName(input.name, directory.workspaces);
  if (nameError) return { ok: false, directory, error: nameError, field: "name" };
  const name = normalizeWorkspaceName(input.name);
  const id = uniqueWorkspaceId(directory, name, input.id);
  if (!id) {
    return {
      ok: false,
      directory,
      error: "A workspace with that id already exists.",
      field: "id",
    };
  }

  let initials: string;
  if (input.initials !== undefined && input.initials.trim() !== "") {
    const iconError = validateWorkspaceIcon(input.initials);
    if (iconError) return { ok: false, directory, error: iconError, field: "initials" };
    initials = input.initials.trim();
  } else {
    initials = initialsForWorkspaceName(name) || name.slice(0, 1).toUpperCase();
  }

  const existingDomains = directory.workspaces.map((workspace) => workspace.domain);
  let domain: string;
  if (input.domain !== undefined && input.domain.trim() !== "") {
    const normalized = input.domain.trim().toLowerCase();
    if (!isWorkspaceDomain(normalized)) {
      return {
        ok: false,
        directory,
        error: "Use 3–24 lowercase letters, numbers or hyphens; start and end with a letter or number.",
        field: "domain",
      };
    }
    if (existingDomains.includes(normalized)) {
      return { ok: false, directory, error: "Another workspace already uses this domain.", field: "domain" };
    }
    domain = normalized;
  } else {
    domain = uniqueWorkspaceDomain(name, existingDomains);
    if (!isWorkspaceDomain(domain)) domain = domainFromWorkspaceName(name);
  }

  const existingCodes = directory.workspaces.map((workspace) => workspace.inviteCode);
  let inviteCode: string;
  if (input.inviteCode !== undefined && input.inviteCode.trim() !== "") {
    const normalized = input.inviteCode.trim().toUpperCase();
    if (!isInviteCode(normalized)) {
      return {
        ok: false,
        directory,
        error: "Use 6–24 uppercase letters, numbers or hyphens; start and end with a letter or number.",
        field: "inviteCode",
      };
    }
    if (existingCodes.includes(normalized)) {
      return { ok: false, directory, error: "That invite code is already in use.", field: "inviteCode" };
    }
    inviteCode = normalized;
  } else {
    inviteCode = generateInviteCode(id, existingCodes);
  }

  const ownerId = input.ownerId?.trim() || DEFAULT_OWNER_ID;
  const createdAt = input.createdAt ?? nowIso();
  const memberIds = (input.memberIds ?? ALL_USER_IDS).filter(Boolean);
  const workspace: WorkspaceRecord = {
    id,
    name,
    initials,
    tone: input.tone ?? toneForWorkspaceId(id),
    domain,
    inviteCode,
    ownerId,
    createdAt,
  };
  const next = cloneWorkspaceDirectory(directory);
  next.workspaces.push(workspace);
  next.channels.push(...initialWorkspaceChannels(workspace, memberIds, createdAt));
  next.activeWorkspaceId = id;
  return { ok: true, directory: next, changed: true, workspace };
}

export function renameWorkspace(
  directory: WorkspaceDirectory,
  workspaceId: string,
  rawName: string,
): WorkspaceOpResult {
  const workspace = findWorkspace(directory, workspaceId);
  if (!workspace) return { ok: false, directory, error: "That workspace no longer exists." };
  const nameError = validateWorkspaceName(rawName, directory.workspaces, workspaceId);
  if (nameError) return { ok: false, directory, error: nameError, field: "name" };
  const name = normalizeWorkspaceName(rawName);
  if (name === workspace.name) {
    return { ok: true, directory, changed: false, workspace };
  }
  const next = cloneWorkspaceDirectory(directory);
  const updated = next.workspaces.find((item) => item.id === workspaceId)!;
  updated.name = name;
  return { ok: true, directory: next, changed: true, workspace: { ...updated } };
}

export function updateWorkspaceGeneral(
  directory: WorkspaceDirectory,
  workspaceId: string,
  draft: WorkspaceGeneralPatch,
): WorkspaceGeneralResult {
  const workspace = findWorkspace(directory, workspaceId);
  if (!workspace) return { ok: false, directory, error: "That workspace no longer exists." };
  const iconSource = draft.icon?.trim() ? draft.icon : draft.initials ?? "";
  const errors = validateWorkspaceGeneralDraft(
    {
      name: draft.name,
      icon: iconSource,
      domain: draft.domain,
      inviteCode: draft.inviteCode,
    },
    directory.workspaces,
    workspaceId,
  );
  const fields = ["name", "icon", "domain", "inviteCode"] as const;
  for (const field of fields) {
    if (errors[field]) {
      return {
        ok: false,
        directory,
        error: errors[field],
        field: field === "icon" ? "initials" : field,
      };
    }
  }
  const name = normalizeWorkspaceName(draft.name);
  const initials = iconSource.trim();
  const domain = draft.domain.trim().toLowerCase();
  const inviteCode = draft.inviteCode.trim().toUpperCase();
  if (
    directory.workspaces.some(
      (item) => item.id !== workspaceId && item.inviteCode === inviteCode,
    )
  ) {
    return {
      ok: false,
      directory,
      error: "That invite code is already in use.",
      field: "inviteCode",
    };
  }
  if (
    workspace.name === name &&
    workspace.initials === initials &&
    workspace.domain === domain &&
    workspace.inviteCode === inviteCode
  ) {
    return { ok: true, directory, changed: false, workspace };
  }
  const next = cloneWorkspaceDirectory(directory);
  const updated = next.workspaces.find((item) => item.id === workspaceId)!;
  updated.name = name;
  updated.initials = initials;
  updated.domain = domain;
  updated.inviteCode = inviteCode;
  return { ok: true, directory: next, changed: true, workspace: { ...updated } };
}

export function deleteWorkspace(
  directory: WorkspaceDirectory,
  workspaceId: string,
): WorkspaceOpResult {
  const workspace = findWorkspace(directory, workspaceId);
  if (!workspace) return { ok: false, directory, error: "That workspace no longer exists." };
  if (directory.workspaces.length <= 1) {
    return {
      ok: false,
      directory,
      error: "You need at least one workspace. Create another before deleting this one.",
    };
  }
  const next = cloneWorkspaceDirectory(directory);
  next.workspaces = next.workspaces.filter((item) => item.id !== workspaceId);
  next.channels = next.channels.filter((channel) => channel.workspaceId !== workspaceId);
  if (next.activeWorkspaceId === workspaceId) {
    next.activeWorkspaceId = next.workspaces[0]!.id;
  }
  return { ok: true, directory: next, changed: true, workspace };
}

function uniqueChannelId(directory: WorkspaceDirectory, workspaceId: string, base: string): string {
  const existing = new Set(directory.channels.map((channel) => channel.id));
  if (!existing.has(base)) return base;
  const scoped = `${workspaceId}-${base}`;
  if (!existing.has(scoped)) return scoped;
  let suffix = 2;
  while (existing.has(`${scoped}-${suffix}`)) suffix += 1;
  return `${scoped}-${suffix}`;
}

export function createChannel(
  directory: WorkspaceDirectory,
  workspaceId: string,
  input: CreateChannelInput,
): WorkspaceOpResult {
  const workspace = findWorkspace(directory, workspaceId);
  if (!workspace) return { ok: false, directory, error: "That workspace no longer exists." };
  const workspaceChannelsList = workspaceChannels(directory, workspaceId);
  const nameError = validateChannelName(
    input.name,
    workspaceChannelsList.map((channel) => channel.name),
  );
  if (nameError) {
    return { ok: false, directory, error: nameError, field: "name" };
  }
  const kind = resolveChannelKind(input.kind);
  const topic = (input.topic ?? "").trim();
  const topicError = validateChannelTopic(topic);
  if (topicError) return { ok: false, directory, error: topicError, field: "topic" };
  const name = normalizeChannelName(input.name);
  const existingIds = new Set(directory.channels.map((channel) => channel.id));
  let id: string;
  if (input.id !== undefined && input.id.trim() !== "") {
    id = slugifyWorkspaceId(input.id, name);
    if (existingIds.has(id)) {
      return { ok: false, directory, error: "A channel with that id already exists.", field: "id" };
    }
  } else {
    id = uniqueChannelId(directory, workspaceId, name);
  }
  const allowedMembers = new Set(ALL_USER_IDS);
  const requested = (input.memberIds ?? []).filter((memberId) => allowedMembers.has(memberId));
  const memberIds = requested.length > 0 ? [...new Set(requested)] : [...ALL_USER_IDS];
  const channel: WorkspaceChannel = {
    id,
    workspaceId,
    name,
    kind,
    topic,
    category: input.category?.trim() || defaultChannelCategory(kind),
    memberIds,
    createdBy: input.createdBy?.trim() || workspace.ownerId,
    createdAt: input.createdAt ?? nowIso(),
  };
  const next = cloneWorkspaceDirectory(directory);
  next.channels.push(channel);
  return { ok: true, directory: next, changed: true, channel: { ...channel } };
}

export function openDirectMessage(
  directory: WorkspaceDirectory,
  workspaceId: string,
  input: OpenDirectMessageInput,
): WorkspaceOpResult {
  const workspace = findWorkspace(directory, workspaceId);
  if (!workspace) return { ok: false, directory, error: "That workspace no longer exists." };
  const userId = input.userId.trim();
  if (!userId) return { ok: false, directory, error: "Pick a member to message.", field: "userId" };
  if (userId === workspace.ownerId) {
    return { ok: false, directory, error: "Pick another member to message.", field: "userId" };
  }
  const user = mockUsers.find((candidate) => candidate.id === userId);
  if (!user) {
    return { ok: false, directory, error: "That member is no longer in the workspace.", field: "userId" };
  }
  const channels = workspaceChannels(directory, workspaceId);
  const existing = channels.find(
    (channel) =>
      channel.kind === "dm" &&
      channel.memberIds.length === 2 &&
      channel.memberIds.includes(workspace.ownerId) &&
      channel.memberIds.includes(userId),
  );
  if (existing) {
    return { ok: true, directory, changed: false, channel: cloneWorkspaceChannel(existing) };
  }
  const id = uniqueChannelId(directory, workspaceId, `dm-${userId}`);
  const channel: WorkspaceChannel = {
    id,
    workspaceId,
    name: input.userName?.trim() || user.name,
    kind: "dm",
    topic: "Direct message",
    category: "Direct Messages",
    memberIds: [workspace.ownerId, userId],
    createdBy: workspace.ownerId,
    createdAt: input.createdAt ?? nowIso(),
  };
  const next = cloneWorkspaceDirectory(directory);
  next.channels.push(channel);
  return { ok: true, directory: next, changed: true, channel: { ...channel } };
}

/** Validate a backend/mirror workspace record before accepting it into local state. */
export function sanitizeWorkspaceRecord(raw: unknown): WorkspaceRecord | null {
  if (typeof raw !== "object" || raw === null) return null;
  const source = raw as Record<string, unknown>;
  if (typeof source.id !== "string" || !source.id.trim()) return null;
  const id = source.id.trim();
  const name =
    typeof source.name === "string" && source.name.trim()
      ? normalizeWorkspaceName(source.name)
      : id;
  const initials =
    typeof source.initials === "string" && source.initials.trim()
      ? source.initials.trim()
      : name.slice(0, 1).toUpperCase();
  const domain =
    typeof source.domain === "string" && isWorkspaceDomain(source.domain.trim().toLowerCase())
      ? source.domain.trim().toLowerCase()
      : domainFromWorkspaceName(name);
  const inviteCode =
    typeof source.inviteCode === "string" && isInviteCode(source.inviteCode.trim().toUpperCase())
      ? source.inviteCode.trim().toUpperCase()
      : normalizeInviteCode(undefined, id, []);
  const tone = toneForWorkspaceId(id);
  const role =
    typeof source.role === "string" &&
    (source.role === "owner" || source.role === "admin" || source.role === "member")
      ? source.role
      : undefined;
  const memberCount =
    typeof source.memberCount === "number" &&
    Number.isFinite(source.memberCount) &&
    source.memberCount > 0
      ? Math.floor(source.memberCount)
      : undefined;
  return {
    id,
    name,
    initials,
    tone,
    domain,
    inviteCode,
    ...(role ? { role } : {}),
    ...(memberCount !== undefined ? { memberCount } : {}),
    ownerId:
      typeof source.ownerId === "string" && source.ownerId.trim()
        ? source.ownerId.trim()
        : DEFAULT_OWNER_ID,
    createdAt:
      typeof source.createdAt === "string" && source.createdAt.trim()
        ? source.createdAt
        : nowIso(),
    ...(source.unread === true ? { unread: true } : {}),
  };
}

export { WORKSPACE_SCHEMA };

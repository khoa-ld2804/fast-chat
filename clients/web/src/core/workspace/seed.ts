/* Deterministic workspace directory seed: identity, per-workspace channels and
 * cloning/normalization helpers. Pure TS, SSR-safe, no Qwik/DOM. */
import { rooms as mockRooms, users as mockUsers } from "../../lib/mock";
import { WORKSPACE_SCHEMA, WORKSPACE_SEED_ISO } from "./constants";
import type {
  WorkspaceChannel,
  WorkspaceChannelKind,
  WorkspaceDirectory,
  WorkspaceRecord,
} from "./types";
import {
  isInviteCode,
  isWorkspaceChannelKind,
  isWorkspaceDomain,
  isWorkspaceTone,
  isRecord,
  normalizeInviteCode,
  slugifyWorkspaceId,
  toneForWorkspaceId,
} from "./validators";
import { validateWorkspaceGeneral } from "../permissions/checks";

const ALL_USER_IDS: string[] = mockUsers.map((user) => user.id);
const FORUM_ROOM_ID = "design-review";
const FORUM_TOPIC = "Share work-in-progress and review threads";
const DOCUMENT_ROOM_ID = "design-notes";
const DOCUMENT_TOPIC = "Living design system notes";

function seedChannel(
  input: Partial<WorkspaceChannel> & {
    id: string;
    workspaceId: string;
    name: string;
    kind: WorkspaceChannelKind;
  },
): WorkspaceChannel {
  const category =
    input.category ??
    (input.kind === "voice"
      ? "Voice"
      : input.kind === "dm"
        ? "Direct Messages"
        : input.kind === "forum"
          ? "Forum"
          : input.kind === "document"
            ? "Documents"
            : "Channels");
  return {
    id: input.id,
    workspaceId: input.workspaceId,
    name: input.name,
    kind: input.kind,
    topic: input.topic ?? "",
    category,
    memberIds: input.memberIds ? [...input.memberIds] : [...ALL_USER_IDS],
    createdBy: input.createdBy ?? "alex",
    createdAt: input.createdAt ?? WORKSPACE_SEED_ISO,
    ...(input.unread !== undefined ? { unread: input.unread } : {}),
    ...(input.mentions !== undefined ? { mentions: input.mentions } : {}),
    ...(input.muted !== undefined ? { muted: input.muted } : {}),
  };
}

function chatWorkspaceChannels(): WorkspaceChannel[] {
  const channels: WorkspaceChannel[] = mockRooms.map((room) => {
    const kind: WorkspaceChannelKind =
      room.kind === "announcement"
        ? "text"
        : room.kind === "voice" || room.kind === "dm"
          ? room.kind
          : "text";
    return seedChannel({
      id: room.id,
      workspaceId: "chat",
      name: room.name,
      kind,
      topic: room.topic ?? "",
      category: room.category ?? (kind === "dm" ? "Direct Messages" : "Channels"),
      memberIds: room.memberIds ? [...room.memberIds] : [...ALL_USER_IDS],
      createdBy: "alex",
      createdAt: WORKSPACE_SEED_ISO,
      unread: room.unread,
      mentions: room.mentions,
      muted: room.muted,
    });
  });
  channels.push(
    seedChannel({
      id: FORUM_ROOM_ID,
      workspaceId: "chat",
      name: FORUM_ROOM_ID,
      kind: "forum",
      topic: FORUM_TOPIC,
      category: "Forum",
      memberIds: ALL_USER_IDS.filter((id) => id !== "ada"),
      createdAt: "2026-12-08T10:00:00.000Z",
    }),
    seedChannel({
      id: DOCUMENT_ROOM_ID,
      workspaceId: "chat",
      name: DOCUMENT_ROOM_ID,
      kind: "document",
      topic: DOCUMENT_TOPIC,
      category: "Documents",
      memberIds: ["alex", "maya", "jonas", "priya", "theo", "sofia"],
      createdAt: "2026-12-06T10:00:00.000Z",
    }),
  );
  return channels;
}

interface ChannelSpec {
  slug: string;
  name: string;
  kind: WorkspaceChannelKind;
  topic: string;
  category?: string;
  memberIds?: readonly string[];
  createdAt?: string;
}

function workspaceChannels(
  workspaceId: string,
  createdAt: string,
  specs: readonly ChannelSpec[],
): WorkspaceChannel[] {
  return specs.map((spec) =>
    seedChannel({
      id: `${workspaceId}-${spec.slug}`,
      workspaceId,
      name: spec.name,
      kind: spec.kind,
      topic: spec.topic,
      category: spec.category,
      memberIds: spec.memberIds ? [...spec.memberIds] : [...ALL_USER_IDS],
      createdBy: "alex",
      createdAt: spec.createdAt ?? createdAt,
    }),
  );
}

function seedWorkspaces(): WorkspaceRecord[] {
  return [
    {
      id: "chat",
      name: "Chat Studio",
      initials: "C",
      tone: "accent",
      domain: "chat-studio",
      inviteCode: "7F3A-K9Q2",
      ownerId: "alex",
      createdAt: WORKSPACE_SEED_ISO,
    },
    {
      id: "atlas",
      name: "Atlas",
      initials: "A",
      tone: toneForWorkspaceId("atlas"),
      domain: "atlas",
      inviteCode: "ATLAS-4K9P",
      ownerId: "alex",
      createdAt: "2026-12-01T09:00:00.000Z",
      unread: true,
    },
    {
      id: "northstar",
      name: "Northstar",
      initials: "N",
      tone: toneForWorkspaceId("northstar"),
      domain: "northstar",
      inviteCode: "NS-7Q2M8X",
      ownerId: "alex",
      createdAt: "2026-12-05T09:00:00.000Z",
    },
    {
      id: "garden",
      name: "Garden",
      initials: "G",
      tone: toneForWorkspaceId("garden"),
      domain: "garden",
      inviteCode: "GARDEN-2F8R",
      ownerId: "alex",
      createdAt: "2026-12-09T09:00:00.000Z",
      unread: true,
    },
  ];
}

function seedChannels(workspaces: readonly WorkspaceRecord[]): WorkspaceChannel[] {
  const channels: WorkspaceChannel[] = [];
  for (const workspace of workspaces) {
    if (workspace.id === "chat") {
      channels.push(...chatWorkspaceChannels());
    } else if (workspace.id === "atlas") {
      channels.push(
        ...workspaceChannels(workspace.id, workspace.createdAt, [
          {
            slug: "general",
            name: "general",
            kind: "text",
            topic: "Company-wide updates and planning",
          },
          {
            slug: "launch",
            name: "launch",
            kind: "text",
            topic: "Launch checklist, dates and owners",
          },
          {
            slug: "product",
            name: "product",
            kind: "text",
            topic: "Roadmap and product decisions",
          },
          {
            slug: "design-review",
            name: "design-review",
            kind: "forum",
            topic: "Share work-in-progress and collect feedback",
          },
          {
            slug: "handbook",
            name: "handbook",
            kind: "document",
            topic: "How we work together",
          },
          {
            slug: "standup",
            name: "standup",
            kind: "voice",
            topic: "Daily sync",
          },
        ]),
      );
    } else if (workspace.id === "northstar") {
      channels.push(
        ...workspaceChannels(workspace.id, workspace.createdAt, [
          {
            slug: "general",
            name: "general",
            kind: "text",
            topic: "Research group announcements",
          },
          {
            slug: "research",
            name: "research",
            kind: "text",
            topic: "Findings, interviews and synthesis",
          },
          {
            slug: "field-notes",
            name: "field-notes",
            kind: "document",
            topic: "Shared research notes",
          },
          {
            slug: "sync",
            name: "sync",
            kind: "voice",
            topic: "Weekly research sync",
          },
        ]),
      );
    } else if (workspace.id === "garden") {
      channels.push(
        ...workspaceChannels(workspace.id, workspace.createdAt, [
          {
            slug: "general",
            name: "general",
            kind: "text",
            topic: "Neighbourhood garden chat",
          },
          {
            slug: "seeds",
            name: "seeds",
            kind: "text",
            topic: "What to plant next season",
          },
          {
            slug: "compost",
            name: "compost",
            kind: "forum",
            topic: "Tips and experiments",
          },
          {
            slug: "watering",
            name: "watering",
            kind: "voice",
            topic: "Weekend planning huddle",
          },
        ]),
      );
    }
  }
  return channels;
}

/** Deterministic fresh directory (default active workspace = chat). */
export function createDefaultWorkspaceDirectory(): WorkspaceDirectory {
  const workspaces = seedWorkspaces();
  const channels = seedChannels(workspaces);
  return {
    schema: WORKSPACE_SCHEMA,
    activeWorkspaceId: "chat",
    workspaces,
    channels,
  };
}

export function cloneWorkspaceRecord(record: WorkspaceRecord): WorkspaceRecord {
  return { ...record };
}

export function cloneWorkspaceChannel(channel: WorkspaceChannel): WorkspaceChannel {
  return { ...channel, memberIds: [...channel.memberIds] };
}

export function cloneWorkspaceDirectory(directory: WorkspaceDirectory): WorkspaceDirectory {
  return {
    schema: WORKSPACE_SCHEMA,
    activeWorkspaceId: directory.activeWorkspaceId,
    workspaces: directory.workspaces.map(cloneWorkspaceRecord),
    channels: directory.channels.map(cloneWorkspaceChannel),
  };
}

function normalizeRecord(raw: unknown, fallback?: WorkspaceRecord): WorkspaceRecord | null {
  if (!isRecord(raw)) return fallback ? cloneWorkspaceRecord(fallback) : null;
  const idRaw = typeof raw.id === "string" ? raw.id.trim().toLowerCase() : "";
  // Server-assigned workspace ids (UUIDv7) are already safe opaque ids;
  // slugifying them would truncate and break membership/selection RPCs.
  const id = idRaw
    ? /^[a-z0-9][a-z0-9_-]{0,63}$/.test(idRaw)
      ? idRaw
      : slugifyWorkspaceId(idRaw)
    : (fallback?.id ?? "");
  if (!id) return null;
  const nameRaw =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim().slice(0, 48)
      : fallback?.name ?? id;
  const initials =
    typeof raw.initials === "string" && raw.initials.trim()
      ? Array.from(raw.initials.trim()).slice(0, 2).join("")
      : fallback?.initials ?? nameRaw.slice(0, 1).toUpperCase();
  const tone = isWorkspaceTone(raw.tone)
    ? raw.tone
    : fallback?.tone ?? toneForWorkspaceId(id);
  const domain = isWorkspaceDomain(raw.domain)
    ? raw.domain
    : fallback?.domain ?? "workspace";
  const inviteCode = isInviteCode(raw.inviteCode)
    ? raw.inviteCode
    : fallback?.inviteCode ?? normalizeInviteCode(undefined, id, []);
  const ownerId =
    typeof raw.ownerId === "string" && raw.ownerId.trim()
      ? raw.ownerId.trim()
      : fallback?.ownerId ?? "alex";
  const createdAt =
    typeof raw.createdAt === "string" && raw.createdAt.trim()
      ? raw.createdAt
      : fallback?.createdAt ?? WORKSPACE_SEED_ISO;
  const role =
    raw.role === "owner" || raw.role === "admin" || raw.role === "member"
      ? raw.role
      : fallback?.role;
  const memberCount =
    typeof raw.memberCount === "number" && Number.isFinite(raw.memberCount) && raw.memberCount > 0
      ? Math.floor(raw.memberCount)
      : fallback?.memberCount;
  return {
    id,
    name: nameRaw,
    initials,
    tone,
    domain,
    inviteCode,
    ownerId,
    createdAt,
    ...(role ? { role } : {}),
    ...(memberCount !== undefined ? { memberCount } : {}),
    ...(raw.unread === true ? { unread: true } : {}),
  };
}

function normalizeChannel(raw: unknown, workspaceId: string): WorkspaceChannel | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!id) return null;
  const kind = isWorkspaceChannelKind(raw.kind) ? raw.kind : "text";
  const name =
    typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : id;
  const topic =
    typeof raw.topic === "string" ? raw.topic.trim().slice(0, 200) : "";
  const category =
    typeof raw.category === "string" && raw.category.trim()
      ? raw.category.trim().slice(0, 80)
      : kind === "voice"
        ? "Voice"
        : kind === "dm"
          ? "Direct Messages"
          : kind === "forum"
            ? "Forum"
            : kind === "document"
              ? "Documents"
              : "Channels";
  const channelWorkspace =
    typeof raw.workspaceId === "string" && raw.workspaceId.trim()
      ? raw.workspaceId.trim()
      : workspaceId;
  const memberIds = Array.isArray(raw.memberIds)
    ? raw.memberIds.filter((value): value is string => typeof value === "string")
    : [];
  return {
    id,
    workspaceId: channelWorkspace,
    name,
    kind,
    topic,
    category,
    memberIds,
    createdBy: typeof raw.createdBy === "string" ? raw.createdBy : "alex",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : WORKSPACE_SEED_ISO,
    ...(typeof raw.unread === "number" && raw.unread > 0 ? { unread: Math.floor(raw.unread) } : {}),
    ...(typeof raw.mentions === "number" && raw.mentions > 0
      ? { mentions: Math.floor(raw.mentions) }
      : {}),
    ...(raw.muted === true ? { muted: true } : {}),
  };
}

/**
 * Normalize untrusted/persisted directory data. Missing or corrupt pieces fall
 * back to the deterministic seed so partial migrations never lose defaults.
 */
export function normalizeWorkspaceDirectory(raw: unknown): WorkspaceDirectory {
  const fallback = createDefaultWorkspaceDirectory();
  if (!isRecord(raw)) return fallback;
  const rawWorkspaces = Array.isArray(raw.workspaces) ? raw.workspaces : [];
  const seenIds = new Set<string>();
  const workspaces: WorkspaceRecord[] = [];
  for (const item of rawWorkspaces) {
    if (workspaces.length >= 50) break;
    const record = normalizeRecord(item);
    if (!record || seenIds.has(record.id)) continue;
    seenIds.add(record.id);
    workspaces.push(record);
  }
  if (workspaces.length === 0) {
    workspaces.push(...fallback.workspaces.map(cloneWorkspaceRecord));
  }
  const existingCodes: string[] = [];
  const normalizedWorkspaces = workspaces.map((workspace) => {
    let code = workspace.inviteCode;
    if (existingCodes.includes(code)) {
      code = normalizeInviteCode(undefined, workspace.id, existingCodes);
    }
    existingCodes.push(code);
    return { ...workspace, inviteCode: code };
  });

  const rawChannels = Array.isArray(raw.channels) ? raw.channels : null;
  const channels: WorkspaceChannel[] = [];
  const channelIds = new Set<string>();
  if (rawChannels) {
    for (const item of rawChannels) {
      if (channels.length >= 500) break;
      const workspaceId =
        isRecord(item) && typeof item.workspaceId === "string" && item.workspaceId
          ? item.workspaceId
          : workspaces[0]?.id ?? "chat";
      if (!normalizedWorkspaces.some((workspace) => workspace.id === workspaceId)) continue;
      const channel = normalizeChannel(item, workspaceId);
      if (!channel || channelIds.has(channel.id)) continue;
      channelIds.add(channel.id);
      channels.push(channel);
    }
  }
  if (!rawChannels || channels.length === 0) {
    for (const workspace of normalizedWorkspaces) {
      const seeded = seedChannels([workspace]);
      channels.push(
        ...(seeded.length > 0
          ? seeded
          : [
              {
                id: `${workspace.id}-general`,
                workspaceId: workspace.id,
                name: "general",
                kind: "text" as const,
                topic: "Workspace-wide discussion",
                category: "Channels",
                memberIds: [...ALL_USER_IDS],
                createdBy: workspace.ownerId,
                createdAt: workspace.createdAt,
              },
            ]),
      );
    }
  } else {
    // Every workspace needs at least a #general channel to stay navigable.
    for (const workspace of normalizedWorkspaces) {
      if (!channels.some((channel) => channel.workspaceId === workspace.id)) {
        const seeded = seedChannels([workspace]);
        channels.push(
          seeded[0] ?? {
            id: `${workspace.id}-general`,
            workspaceId: workspace.id,
            name: "general",
            kind: "text",
            topic: "Workspace-wide discussion",
            category: "Channels",
            memberIds: [...ALL_USER_IDS],
            createdBy: workspace.ownerId,
            createdAt: workspace.createdAt,
          },
        );
      }
    }
  }

  const requestedActive =
    typeof raw.activeWorkspaceId === "string" ? raw.activeWorkspaceId : "";
  const activeWorkspaceId = normalizedWorkspaces.some(
    (workspace) => workspace.id === requestedActive,
  )
    ? requestedActive
    : normalizedWorkspaces[0]!.id;

  return {
    schema: WORKSPACE_SCHEMA,
    activeWorkspaceId,
    workspaces: normalizedWorkspaces,
    channels,
  };
}

export function parseWorkspaceDirectory(raw: string | null): WorkspaceDirectory {
  if (!raw) return createDefaultWorkspaceDirectory();
  try {
    return normalizeWorkspaceDirectory(JSON.parse(raw) as unknown);
  } catch {
    return createDefaultWorkspaceDirectory();
  }
}

/** Shape guard used by tests/adapters to detect unsupported future schemas. */
export function isWorkspaceDirectory(value: unknown): value is WorkspaceDirectory {
  if (!isRecord(value)) return false;
  return (
    value.schema === WORKSPACE_SCHEMA &&
    typeof value.activeWorkspaceId === "string" &&
    Array.isArray(value.workspaces) &&
    Array.isArray(value.channels)
  );
}

/** Validate the domain-level general settings (icon/domain/invite/name). */
export function validateSyncedGeneral(
  general: { name: string; icon: string; domain: string; inviteCode: string },
): boolean {
  return Object.values(validateWorkspaceGeneral(general)).every((value) => !value);
}

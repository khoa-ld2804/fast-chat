import {
  RoomKind,
  type Room as ProtoRoom,
  type Workspace as ProtoWorkspace,
} from "../../../gen/chat/v1/chat_pb";
import { ChatApiError } from "../../../core/api/errors";
import { normalizeWorkspaceState } from "../../../core/permissions/index";
import type { WorkspaceState } from "../../../core/permissions/types";
import {
  createWorkspaceAccessState,
  isWorkspaceTone,
} from "../../../core/workspace/index";
import type {
  Workspace,
  WorkspaceApi,
  WorkspaceChannel,
  WorkspaceChannelKind,
} from "../../../core/api/types";
import { workspaceChannelFromRoom } from "../../workspace/channel-mapping";
import {
  createWorkspaceDirectoryStore,
  WORKSPACE_ROOM_PAGE_SIZE,
  type WorkspaceDirectorySource,
} from "../../workspace/directory-store";
import { mapRoom } from "./chat-mappers";
import { mapConnectError } from "./errors";
import { isoOr } from "./proto";
import { clients } from "./transport";

/* ------------------------- workspaces layer --------------------------- */
/* Workspace identity, switching, general settings, deletion and channels use
 * WorkspaceService + workspace-scoped RoomService.CreateRoom. Client-only
 * extensions (member/role/override access state, no server table) stay local. */

async function workspaceRpc<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const mapped = mapConnectError(error);
    if (
      mapped.reason === "invalid_token" ||
      mapped.reason === "unauthenticated"
    ) {
      throw new ChatApiError("unauthenticated", mapped.message, {
        cause: error,
        code: mapped.code,
        field: mapped.field,
        retryable: mapped.retryable,
        retryAfterMs: mapped.retryAfterMs,
        limit: mapped.limit,
        currentRevision: mapped.currentRevision,
        stepUpMaxAgeS: mapped.stepUpMaxAgeS,
        providerId: mapped.providerId,
        action: mapped.action,
      });
    }
    throw mapped;
  }
}

function mapWorkspace(workspace: ProtoWorkspace): Workspace {
  const role =
    workspace.role === "owner" ||
    workspace.role === "admin" ||
    workspace.role === "member"
      ? workspace.role
      : undefined;
  return {
    id: workspace.id,
    name: workspace.name,
    initials: workspace.initials || workspace.name.slice(0, 1).toUpperCase(),
    tone: isWorkspaceTone(workspace.tone) ? workspace.tone : "accent",
    domain: workspace.domain,
    inviteCode: workspace.inviteCode,
    ownerId: workspace.ownerId,
    createdAt: isoOr(workspace.createdAt),
    ...(role ? { role } : {}),
    ...(workspace.memberCount > 0
      ? { memberCount: workspace.memberCount }
      : {}),
  };
}

function roomKindForWorkspaceChannel(
  kind: WorkspaceChannelKind | undefined,
): RoomKind {
  switch (kind) {
    case "dm":
      return RoomKind.DIRECT;
    case "forum":
      return RoomKind.FORUM;
    case "document":
      return RoomKind.DOCUMENT;
    default:
      return RoomKind.GROUP;
  }
}

function mapWorkspaceChannel(
  room: ProtoRoom,
  fallbackWorkspaceId = "",
): WorkspaceChannel {
  return workspaceChannelFromRoom(
    mapRoom(room),
    room.workspaceId || fallbackWorkspaceId,
  );
}

export function createRemoteWorkspacesApi(): WorkspaceApi {
  const accessCache = new Map<string, WorkspaceState>();

  const source: WorkspaceDirectorySource = {
    async fetchWorkspaces() {
      const res = await workspaceRpc(() =>
        clients().workspaces.listWorkspaces({}),
      );
      return {
        workspaces: res.workspaces.map(mapWorkspace),
        activeWorkspaceId: res.activeWorkspaceId,
      };
    },
    async fetchRoomPage(workspaceId, cursor) {
      const res = await workspaceRpc(() =>
        clients().rooms.listRooms({
          pageSize: WORKSPACE_ROOM_PAGE_SIZE,
          cursor,
          workspaceId,
        }),
      );
      return {
        rooms: res.rooms.map(mapRoom),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async select(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.selectWorkspace({ workspaceId: req.workspaceId }),
      );
      return {
        ...(res.workspace ? { workspace: mapWorkspace(res.workspace) } : {}),
        activeWorkspaceId: res.activeWorkspaceId || res.workspace?.id,
      };
    },
    async create(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.createWorkspace({
          name: req.name,
          initials: req.initials ?? "",
          tone: "",
        }),
      );
      const workspace = res.workspace ? mapWorkspace(res.workspace) : undefined;
      const channel = res.generalChannel
        ? mapWorkspaceChannel(res.generalChannel, workspace?.id)
        : undefined;
      return {
        ...(workspace ? { workspace } : {}),
        ...(channel ? { channel } : {}),
        ...(workspace ? { activeWorkspaceId: workspace.id } : {}),
        ...(channel ? { activeChannels: [channel] } : {}),
        created: true,
      };
    },
    async updateGeneral(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.updateWorkspaceGeneral({
          workspaceId: req.workspaceId,
          name: req.name,
          initials: req.icon,
          tone: "",
          domain: req.domain,
          inviteCode: req.inviteCode,
        }),
      );
      return res.workspace ? { workspace: mapWorkspace(res.workspace) } : {};
    },
    async rename(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.renameWorkspace({
          workspaceId: req.workspaceId,
          name: req.name,
        }),
      );
      return res.workspace ? { workspace: mapWorkspace(res.workspace) } : {};
    },
    async deleteWorkspace(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.deleteWorkspace({ workspaceId: req.workspaceId }),
      );
      return {
        ...(res.activeWorkspaceId
          ? { activeWorkspaceId: res.activeWorkspaceId }
          : {}),
      };
    },
    async createChannel(req) {
      const room = await workspaceRpc(() =>
        clients().rooms.createRoom({
          kind: roomKindForWorkspaceChannel(req.kind),
          name: req.name,
          topic: req.topic ?? "",
          memberIds: [],
          clientRequestId: req.clientRequestId ?? "",
          workspaceId: req.workspaceId,
        }),
      );
      return {
        channel: mapWorkspaceChannel(room, req.workspaceId),
        created: true,
      };
    },
    async openDirectMessage(req) {
      const room = await workspaceRpc(() =>
        clients().rooms.createRoom({
          kind: RoomKind.DIRECT,
          name: req.userName?.trim() ?? "",
          topic: "Direct message",
          memberIds: [req.userId],
          clientRequestId: req.clientRequestId ?? "",
          workspaceId: req.workspaceId,
        }),
      );
      return {
        channel: mapWorkspaceChannel(room, req.workspaceId),
        created: true,
      };
    },
    async getAccess(req) {
      const proto = await workspaceRpc(() =>
        clients().workspaces.getWorkspace({ workspaceId: req.workspaceId }),
      );
      const workspace = mapWorkspace(proto);
      const state = createWorkspaceAccessState(
        workspace,
        accessCache.get(workspace.id),
      );
      accessCache.set(workspace.id, state);
      return {
        workspaceId: workspace.id,
        state: normalizeWorkspaceState(state),
      };
    },
    async updateAccess(req) {
      const state = normalizeWorkspaceState(req.state);
      accessCache.set(req.workspaceId, state);
      return { workspaceId: req.workspaceId, state };
    },
    async reset() {
      accessCache.clear();
    },
  };
  return createWorkspaceDirectoryStore(source);
}

/* Pure mapping from chat rooms to workspace sidebar channels. */
import type {
  Room,
  WorkspaceChannel,
  WorkspaceChannelKind,
} from "../../core/api/types";
import { defaultChannelCategory } from "../../core/workspace/index.ts";

function workspaceChannelKind(room: Room): WorkspaceChannelKind {
  switch (room.kind) {
    case "direct":
      return "dm";
    case "forum":
      return "forum";
    case "document":
      return "document";
    default:
      return "text";
  }
}

export function workspaceChannelFromRoom(
  room: Room,
  workspaceId: string,
): WorkspaceChannel {
  const kind = workspaceChannelKind(room);
  return {
    id: room.id,
    workspaceId,
    name: room.name,
    kind,
    topic: room.topic,
    category: defaultChannelCategory(kind),
    memberIds: room.memberIds ? [...room.memberIds] : [],
    createdBy: room.ownerId,
    createdAt: room.createdAt,
    ...(room.unread ? { unread: room.unread } : {}),
    ...(room.mentions ? { mentions: room.mentions } : {}),
    ...(room.muted ? { muted: true } : {}),
  };
}

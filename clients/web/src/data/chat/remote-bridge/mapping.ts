/* Pure API-to-chat-view mapping for messages, attachments, rooms, workspaces,
 * client request ids, and reply/thread derivation. */
import type {
  ChatAttachment,
  ChatMessage,
  ChatRoom,
  ChatUser,
  ChatWorkspace,
} from "~/core/chat/types";
import type {
  Attachment as ApiAttachment,
  Message as ApiMessage,
  Room as ApiRoom,
  Workspace as ApiWorkspace,
} from "~/core/api/types";

function clockTime(iso: string): { time: string; day: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { time: "", day: "Today" };
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const day = sameDay
    ? "Today"
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return { time, day };
}

function mapAttachment(att: ApiAttachment): ChatAttachment {
  const isImage = att.contentType.startsWith("image/");
  return {
    id: att.id,
    kind: isImage ? "image" : "file",
    name: att.filename,
    meta: att.size
      ? `${Math.max(1, Math.round(att.size / 1024))} KB`
      : undefined,
    status: "ready",
    progress: 100,
    sizeBytes: att.size,
    contentType: att.contentType,
    ...(att.downloadUrl ? { url: att.downloadUrl } : {}),
  };
}

export function toChatMessage(
  msg: ApiMessage,
  users: Record<string, ChatUser>,
  byId: Map<string, ApiMessage>,
): ChatMessage {
  const { time, day } = clockTime(msg.createdAt);
  const parent = msg.replyToMessageId
    ? byId.get(msg.replyToMessageId)
    : undefined;
  const attachments = msg.attachments
    .filter((a) => a.status !== "deleted")
    .map(mapAttachment);
  return {
    id: msg.id,
    authorId: msg.senderId,
    time,
    day,
    createdAt: msg.createdAt,
    roomSeq: msg.roomSeq,
    text: msg.text,
    edited: !!msg.editedAt,
    deleted: !!msg.deletedAt,
    pending: false,
    failed: false,
    ...(msg.replyToMessageId ? { replyToId: msg.replyToMessageId } : {}),
    replyTo: msg.replyToMessageId
      ? {
          author: users[parent?.senderId ?? ""]?.name ?? "Unknown member",
          text: parent?.text ?? "",
        }
      : null,
    attachments: attachments.length ? attachments : undefined,
    reactions: msg.reactions?.length
      ? msg.reactions.map((reaction) => ({
          emoji: reaction.emoji,
          count: reaction.count,
          mine: reaction.mine === true,
        }))
      : undefined,
    thread: null,
    pinned: msg.pinned === true,
  };
}

export function toChatWorkspace(workspace: ApiWorkspace): ChatWorkspace {
  const tones: readonly ChatWorkspace["tone"][] = [
    "accent",
    "success",
    "warning",
    "danger",
    "neutral",
  ];
  return {
    id: workspace.id,
    name: workspace.name,
    initials: workspace.initials || workspace.name.slice(0, 1).toUpperCase(),
    tone: tones.includes(workspace.tone as ChatWorkspace["tone"])
      ? (workspace.tone as ChatWorkspace["tone"])
      : "neutral",
    ...(workspace.role ? { role: workspace.role } : {}),
    ...(workspace.memberCount !== undefined
      ? { memberCount: workspace.memberCount }
      : {}),
    ...(workspace.unread ? { unread: true } : {}),
  };
}

export function mapRoom(room: ApiRoom): ChatRoom {
  const kindMap: Record<string, ChatRoom["kind"]> = {
    group: "text",
    direct: "dm",
    forum: "forum",
    document: "document",
  };
  return {
    id: room.id,
    name: room.name,
    kind: kindMap[room.kind] ?? "text",
    ...(room.topic ? { topic: room.topic } : {}),
    ...(room.unread ? { unread: room.unread } : {}),
    ...(room.mentions ? { mentions: room.mentions } : {}),
    ...(room.muted ? { muted: true } : {}),
  };
}

export function mapRooms(
  rooms: ApiRoom[],
  users: Record<string, ChatUser>,
): ChatRoom[] {
  return rooms.map((room) => {
    const mapped = mapRoom(room);
    if (mapped.kind !== "dm") return mapped;
    const matching = Object.values(users).find(
      (user) => user.name.toLowerCase() === mapped.name.toLowerCase(),
    );
    return matching ? { ...mapped, userId: matching.id } : mapped;
  });
}

export function newClientId(): string {
  try {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function deriveReplies(
  messages: ApiMessage[],
  users: Record<string, ChatUser>,
  byId: Map<string, ApiMessage>,
): { top: ChatMessage[]; repliesByParent: Record<string, ChatMessage[]> } {
  const top: ChatMessage[] = [];
  const repliesByParent: Record<string, ChatMessage[]> = {};
  for (const raw of messages) {
    const msg = toChatMessage(raw, users, byId);
    if (msg.replyToId) {
      (repliesByParent[msg.replyToId] ??= []).push(msg);
    } else {
      top.push(msg);
    }
  }
  for (const parent of top) {
    const replies = repliesByParent[parent.id];
    if (replies && replies.length > 0) {
      const participants = new Set<string>([parent.authorId]);
      for (const reply of replies) participants.add(reply.authorId);
      parent.thread = {
        count: replies.filter((r) => !r.deleted).length,
        lastAt: replies[replies.length - 1]!.time,
        unread: false,
        participantIds: [...participants],
      };
    }
  }
  return { top, repliesByParent };
}

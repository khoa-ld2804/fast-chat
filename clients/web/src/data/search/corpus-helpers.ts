/* Search corpus snapshot normalization: parses localStorage snapshots and seed records. */
import { toneForId } from "../../core/chat/seed.ts";
import type {
  ChatRoom,
  ChatRoomKind,
  ChatUser,
  PresenceState,
} from "../../core/chat/types.ts";
import type { MockSnapshot, RawRecord } from "./corpus-contract.ts";

export function isRecord(value: unknown): value is RawRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(record: RawRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

export function readRaw(storage: Storage | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function parseMockSnapshot(value: unknown): MockSnapshot | null {
  if (!isRecord(value) || value.schema !== 1 || !isRecord(value.users))
    return null;

  const messageList: RawRecord[] = [];
  let hasMessages = false;
  if (isRecord(value.messages)) {
    hasMessages = true;
    for (const [roomId, list] of Object.entries(value.messages)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!isRecord(item)) continue;
        messageList.push(
          typeof item.roomId === "string" ? item : { ...item, roomId },
        );
      }
    }
  }

  const forumPosts = isRecord(value.forumPosts)
    ? Object.values(value.forumPosts).filter(isRecord)
    : [];
  const forumComments = isRecord(value.forumComments)
    ? Object.values(value.forumComments).filter(isRecord)
    : [];
  const documents = isRecord(value.documents)
    ? Object.values(value.documents).filter(isRecord)
    : [];

  return {
    users: value.users,
    rooms: Array.isArray(value.rooms) ? value.rooms.filter(isRecord) : null,
    messageList,
    hasMessages,
    forumPosts,
    forumComments,
    hasForum: isRecord(value.forumPosts) || isRecord(value.forumComments),
    documents,
  };
}

export function parsePresence(value: unknown): PresenceState {
  if (
    value === "online" ||
    value === "idle" ||
    value === "dnd" ||
    value === "offline"
  ) {
    return value;
  }
  if (value === "away") return "idle";
  if (value === "busy") return "dnd";
  return "offline";
}

export function relativeLabel(iso: string, nowMs: number): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const diff = Math.max(0, nowMs - time);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < 45_000) return "just now";
  if (diff < hour) return `${Math.max(1, Math.round(diff / minute))}m ago`;
  if (diff < day) return `${Math.max(1, Math.round(diff / hour))}h ago`;
  if (diff < 7 * day) return `${Math.max(1, Math.round(diff / day))}d ago`;
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function fileKindLabel(kind: string): string {
  if (kind === "image") return "Image";
  if (kind === "voice") return "Voice note";
  return "File";
}

export function roomKindLabel(kind: ChatRoomKind): string {
  switch (kind) {
    case "voice":
      return "Voice room";
    case "dm":
      return "Direct message";
    case "forum":
      return "Forum";
    case "document":
      return "Document";
    default:
      return "Channel";
  }
}

export function defaultRoomTopic(kind: ChatRoomKind): string {
  switch (kind) {
    case "voice":
      return "Voice room";
    case "dm":
      return "Direct message";
    case "forum":
      return "Discussion threads";
    case "document":
      return "Shared document";
    default:
      return "Channel";
  }
}

export function attachmentKind(
  value: unknown,
  contentType: unknown,
): "image" | "file" | "voice" {
  if (value === "image" || value === "file" || value === "voice") return value;
  if (typeof contentType === "string") {
    if (contentType.startsWith("image/")) return "image";
    if (contentType.startsWith("audio/")) return "voice";
  }
  return "file";
}

export function mergeMockUsers(
  users: Record<string, ChatUser>,
  seedUsers: Record<string, ChatUser>,
  rawUsers: RawRecord,
): void {
  for (const [id, value] of Object.entries(rawUsers)) {
    if (!id || id === "mfa" || id.startsWith("mfa_")) continue;
    if (!isRecord(value)) continue;
    const base = seedUsers[id];
    const name =
      (str(value, "displayName") ?? "").trim() ||
      (str(value, "name") ?? "").trim() ||
      base?.name ||
      id;
    const handle = (str(value, "handle") ?? "").trim() || base?.handle || id;
    const team = (str(value, "team") ?? "").trim();
    const statusNote = (str(value, "statusNote") ?? "").trim();
    const presence = parsePresence(value.presence ?? base?.presence);
    users[id] = {
      id,
      name,
      handle,
      role: team || base?.role,
      presence,
      tone: base?.tone ?? toneForId(id),
      ...(statusNote ? { statusNote } : {}),
    };
  }
}

export function parseMockRooms(
  rawRooms: RawRecord[],
  seedRoomsById: Record<string, ChatRoom>,
  currentUserId: string,
): ChatRoom[] {
  const rooms: ChatRoom[] = [];
  for (const raw of rawRooms) {
    const id = (str(raw, "id") ?? "").trim();
    if (!id) continue;
    const seedRoom = seedRoomsById[id];
    const rawKind = str(raw, "kind");
    let kind: ChatRoomKind;
    if (rawKind === "direct") kind = "dm";
    else if (rawKind === "forum") kind = "forum";
    else if (rawKind === "document") kind = "document";
    else if (
      seedRoom &&
      (seedRoom.kind === "voice" || seedRoom.kind === "dm")
    ) {
      kind = seedRoom.kind;
    } else kind = seedRoom?.kind ?? "text";

    const memberIds = Array.isArray(raw.memberIds)
      ? raw.memberIds.filter(
          (entry): entry is string => typeof entry === "string",
        )
      : undefined;
    const name = (str(raw, "name") ?? "").trim() || seedRoom?.name || id;
    const topic = (str(raw, "topic") ?? "").trim() || seedRoom?.topic;
    const userId =
      kind === "dm"
        ? (seedRoom?.userId ??
          memberIds?.find((member) => member !== currentUserId))
        : undefined;
    const room: ChatRoom = {
      id,
      name,
      kind,
      ...(topic ? { topic } : {}),
      ...(userId ? { userId } : {}),
      ...(memberIds
        ? { memberIds: [...memberIds], memberCount: memberIds.length }
        : {}),
    };
    rooms.push(room);
  }
  return rooms;
}

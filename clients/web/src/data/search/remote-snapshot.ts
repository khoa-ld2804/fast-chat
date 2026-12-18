/* Remote search corpus snapshot: real backend rooms/messages mirrored to
 * localStorage so the existing global-search corpus builder can index real DB
 * content without changing the search UI contract. */

export const SEARCH_REMOTE_STORAGE_KEY = "chat.search.remote.v1";

export interface RemoteSearchMessage {
  id: string;
  roomId: string;
  senderId: string;
  text: string;
  createdAt?: string;
  deletedAt?: string;
  attachments?: Array<{ id?: string; kind: "image" | "file"; name: string; meta?: string }>;
}

export interface RemoteSearchUser {
  displayName: string;
  handle?: string;
  team?: string;
}

export interface RemoteSearchRoom {
  id: string;
  name: string;
  kind: string;
  topic?: string;
}

export interface RemoteSearchSnapshotInput {
  users: Record<string, RemoteSearchUser>;
  rooms: RemoteSearchRoom[];
  messages: RemoteSearchMessage[];
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function writeRemoteSearchSnapshot(input: RemoteSearchSnapshotInput): void {
  const storage = safeStorage();
  if (!storage) return;
  const byRoom: Record<string, RemoteSearchMessage[]> = {};
  for (const message of input.messages) {
    if (!message.id || !message.roomId) continue;
    (byRoom[message.roomId] ??= []).push(message);
  }
  const snapshot = {
    schema: 1,
    users: input.users,
    rooms: input.rooms,
    messages: byRoom,
  };
  try {
    storage.setItem(SEARCH_REMOTE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    /* storage quota/unavailable: search falls back to seed corpus */
  }
}

export function buildRemoteSearchInput(
  users: Record<string, { name: string; handle?: string; role?: string }>,
  rooms: Array<{ id: string; name: string; kind: string; topic?: string }>,
  messages: Array<{
    id: string;
    roomId: string;
    senderId: string;
    text: string;
    createdAt?: string;
    deletedAt?: string;
    attachments?: Array<{ id?: string; filename: string; contentType: string; size?: number }>;
  }>,
): RemoteSearchSnapshotInput {
  return {
    users: Object.fromEntries(
      Object.entries(users).map(([id, user]) => [
        id,
        {
          displayName: user.name,
          ...(user.handle ? { handle: user.handle } : {}),
          ...(user.role ? { team: user.role } : {}),
        },
      ]),
    ),
    rooms: rooms.map((room) => ({
      id: room.id,
      name: room.name,
      kind: room.kind,
      ...(room.topic ? { topic: room.topic } : {}),
    })),
    messages: messages.map((m) => ({
      id: m.id,
      roomId: m.roomId,
      senderId: m.senderId,
      text: m.text,
      ...(m.createdAt ? { createdAt: m.createdAt } : {}),
      ...(m.deletedAt ? { deletedAt: m.deletedAt } : {}),
      ...(m.attachments && m.attachments.length > 0
        ? {
            attachments: m.attachments.map((a) => ({
              ...(a.id ? { id: a.id } : {}),
              kind: (a.contentType.startsWith("image/") ? "image" : "file") as "image" | "file",
              name: a.filename,
              ...(a.size ? { meta: `${Math.max(1, Math.round(a.size / 1024))} KB` } : {}),
            })),
          }
        : {}),
    })),
  };
}

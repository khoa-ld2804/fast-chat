/* Remote history cache and search snapshot state: shared last-known API
 * messages, per-API room history caches, lazy history loading, and local-search
 * snapshot invalidation. */
import type { ChatStore } from "~/core/chat/store";
import type { ChatUser } from "~/core/chat/types";
import type { ChatApi, Message as ApiMessage } from "~/core/api/types";
import {
  buildRemoteSearchInput,
  writeRemoteSearchSnapshot,
} from "~/data/search/remote-snapshot";
import { deriveReplies } from "./mapping";

export const cachedMessages = new Map<string, ApiMessage>();

export const TYPING_CLEAR_MS = 6000;
export const PRESENCE_DEBOUNCE_MS = 250;
export const MAX_SUBSCRIBED_ROOMS = 200;
const ROOM_HISTORY_LIMIT = 200;

interface RoomHistoryCache {
  workspaceId: string | null;
  /** Rooms whose latest history page is already hydrated in the store. */
  loadedRooms: Set<string>;
  /** Dedupes concurrent selects of the same room. */
  inFlight: Map<string, Promise<boolean>>;
  /** Last known room seq from ListRooms metadata (for latest-page fetch). */
  roomLastSeq: Map<string, number>;
  /** Bumped on workspace reset so stale responses are dropped. */
  generation: number;
}

const roomHistoryCaches = new WeakMap<ChatApi, RoomHistoryCache>();

export function roomHistoryCache(api: ChatApi): RoomHistoryCache {
  let cache = roomHistoryCaches.get(api);
  if (!cache) {
    cache = {
      workspaceId: null,
      loadedRooms: new Set(),
      inFlight: new Map(),
      roomLastSeq: new Map(),
      generation: 0,
    };
    roomHistoryCaches.set(api, cache);
  }
  return cache;
}

function searchSnapshotMessages(): Array<{
  id: string;
  roomId: string;
  senderId: string;
  text: string;
  createdAt?: string;
  deletedAt?: string;
  attachments?: Array<{
    id?: string;
    filename: string;
    contentType: string;
    size?: number;
  }>;
}> {
  return [...cachedMessages.values()].map((m) => ({
    id: m.id,
    roomId: m.roomId,
    senderId: m.senderId,
    text: m.text,
    createdAt: m.createdAt,
    ...(m.deletedAt ? { deletedAt: m.deletedAt } : {}),
    attachments: (m.attachments ?? []).map((a) => ({
      id: a.id,
      filename: a.filename,
      contentType: a.contentType,
      size: a.size,
    })),
  }));
}

/** Mirrors loaded messages + the full room directory into localStorage for
 * local search. Never fetches room history. */
export function writeSearchSnapshot(store: ChatStore): void {
  const ctx = store.getContext();
  writeRemoteSearchSnapshot(
    buildRemoteSearchInput(
      ctx.users,
      ctx.seed.rooms.map((room) => ({
        id: room.id,
        name: room.name,
        kind: room.kind,
        ...(room.topic ? { topic: room.topic } : {}),
      })),
      searchSnapshotMessages(),
    ),
  );
}

function unknownAuthors(
  store: ChatStore,
  messages: readonly ApiMessage[],
): ChatUser[] {
  const authors: ChatUser[] = [];
  const seen = new Set<string>();
  for (const m of messages) {
    const senderId = m.senderId;
    if (!senderId || seen.has(senderId)) continue;
    seen.add(senderId);
    if (store.getContext().users[senderId]) continue;
    authors.push({
      id: senderId,
      name: senderId,
      handle: senderId,
      presence: "online",
    });
  }
  return authors;
}

function hydrateRoomMessagesInStore(
  store: ChatStore,
  roomId: string,
  messages: readonly ApiMessage[],
  cache: RoomHistoryCache,
): void {
  const sorted = [...messages].sort((a, b) => a.roomSeq - b.roomSeq);
  for (const message of sorted) cachedMessages.set(message.id, message);
  const last = sorted[sorted.length - 1];
  if (last) {
    cache.roomLastSeq.set(
      roomId,
      Math.max(cache.roomLastSeq.get(roomId) ?? 0, last.roomSeq),
    );
  }
  const users = store.getContext().users;
  const authors = unknownAuthors(store, sorted);
  if (authors.length > 0) {
    store.dispatch({ type: "users/hydrateRemote", users: authors });
  }
  const byId = new Map(sorted.map((message) => [message.id, message]));
  const derived = deriveReplies(sorted, users, byId);
  store.dispatch({
    type: "messages/hydrateFromRemote",
    messagesByRoom: { [roomId]: derived.top },
    ...(Object.keys(derived.repliesByParent).length > 0
      ? { repliesByParent: derived.repliesByParent }
      : {}),
  });
  writeSearchSnapshot(store);
}

/** Lazily fetches one room's latest 200 messages. Concurrent selects share the
 * same promise; loaded rooms and stale workspace generations are no-ops.
 * Forum/document rooms have their own data loaders (posts/document RPC) and
 * message history RPCs reject non-message room kinds. */
export function loadRoomHistory(
  store: ChatStore,
  api: ChatApi,
  roomId: string,
  options: { isCancelled?: () => boolean } = {},
): Promise<boolean> {
  const cache = roomHistoryCache(api);
  const cancelled = () => options.isCancelled?.() === true;
  if (!roomId || cancelled()) return Promise.resolve(false);
  if (cache.loadedRooms.has(roomId)) return Promise.resolve(true);
  const room = store.getContext().seed.rooms.find((item) => item.id === roomId);
  if (room && (room.kind === "forum" || room.kind === "document")) {
    cache.loadedRooms.add(roomId);
    return Promise.resolve(true);
  }
  const existing = cache.inFlight.get(roomId);
  if (existing) return existing;

  const generation = cache.generation;
  const workspaceId = cache.workspaceId;
  const lastSeq = cache.roomLastSeq.get(roomId) ?? 0;
  const run = (async (): Promise<boolean> => {
    try {
      const history = await api.messages.getHistory({
        roomId,
        limit: ROOM_HISTORY_LIMIT,
        ...(lastSeq > 0 ? { beforeSeq: lastSeq + 1 } : {}),
      });
      if (
        options.isCancelled?.() === true ||
        cache.generation !== generation ||
        cache.workspaceId !== workspaceId
      ) {
        return false;
      }
      hydrateRoomMessagesInStore(store, roomId, history.messages, cache);
      cache.loadedRooms.add(roomId);
      return true;
    } catch {
      return false;
    }
  })();
  cache.inFlight.set(roomId, run);
  void run.finally(() => {
    if (cache.inFlight.get(roomId) === run) cache.inFlight.delete(roomId);
  });
  return run;
}
export function notifySearchInvalidated(): void {
  try {
    window.dispatchEvent(new CustomEvent("chat:search-invalidate"));
  } catch {
    /* non-browser */
  }
}

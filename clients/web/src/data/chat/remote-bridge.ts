/* Real-backend bridge for the chat Qwik adapter: initial hydration from
 * ConnectRPC, live Centrifugo room/user events applied to the chat store,
 * authoritative message mutations, typing, read-state and presence. */
import type { ChatStore, CreateRoomInput } from "~/core/chat/store";
import type {
  ChatAttachment,
  ChatMessage,
  ChatRoom,
  ChatUser,
  ChatWorkspace,
} from "~/core/chat/types";
import type {
  ChatApi,
  Message as ApiMessage,
  Attachment as ApiAttachment,
  Room as ApiRoom,
  Workspace as ApiWorkspace,
} from "~/core/api/types";
import type { RealtimeEvent } from "~/core/realtime/events.ts";
import { markRoomPrefetched } from "~/lib/room-load";
import { createRemoteRealtime, type RemoteRealtimeHandle } from "~/data/realtime/remote";
import { getRealtimeGrant } from "~/data/api/remote";
import { setAuthToken } from "~/data/api/remote-config";
import { WORKSPACE_DIRECTORY_EVENT } from "~/data/workspace/storage";
import { getWorkspaceDirectory } from "~/data/workspace/directory-store";
import {
  buildRemoteSearchInput,
  writeRemoteSearchSnapshot,
} from "~/data/search/remote-snapshot";

export interface ChatRemoteBridge {
  sendMessage(roomId: string, text: string, attachment?: ChatAttachment): Promise<void>;
  sendReply(parentId: string, text: string): Promise<void>;
  editMessage(messageId: string, text: string): Promise<void>;
  deleteMessage(messageId: string): Promise<void>;
  toggleReaction(messageId: string, emoji: string): Promise<void>;
  togglePin(messageId: string): Promise<void>;
  selectWorkspace(workspaceId: string): Promise<void>;
  createWorkspace(name: string, initials?: string): Promise<void>;
  createRoom(name: string, options?: CreateRoomInput): Promise<void>;
  sendTyping(roomId: string, typing: boolean): Promise<void>;
  markRead(roomId?: string): void;
  selectRoom(roomId: string): Promise<void>;
  refreshPresence(roomId: string): Promise<void>;
  dispose(): void;
}

const cachedMessages = new Map<string, ApiMessage>();

const TYPING_CLEAR_MS = 6000;
const PRESENCE_DEBOUNCE_MS = 250;
const MAX_SUBSCRIBED_ROOMS = 200;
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

function roomHistoryCache(api: ChatApi): RoomHistoryCache {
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
  attachments?: Array<{ id?: string; filename: string; contentType: string; size?: number }>;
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
function writeSearchSnapshot(store: ChatStore): void {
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

function unknownAuthors(store: ChatStore, messages: readonly ApiMessage[]): ChatUser[] {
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
    cache.roomLastSeq.set(roomId, Math.max(cache.roomLastSeq.get(roomId) ?? 0, last.roomSeq));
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
function loadRoomHistory(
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
    meta: att.size ? `${Math.max(1, Math.round(att.size / 1024))} KB` : undefined,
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
  const parent = msg.replyToMessageId ? byId.get(msg.replyToMessageId) : undefined;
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
    ...(workspace.memberCount !== undefined ? { memberCount: workspace.memberCount } : {}),
    ...(workspace.unread ? { unread: true } : {}),
  };
}

function mapRoom(room: ApiRoom): ChatRoom {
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

function mapRooms(rooms: ApiRoom[], users: Record<string, ChatUser>): ChatRoom[] {
  return rooms.map((room) => {
    const mapped = mapRoom(room);
    if (mapped.kind !== "dm") return mapped;
    const matching = Object.values(users).find(
      (user) => user.name.toLowerCase() === mapped.name.toLowerCase(),
    );
    return matching ? { ...mapped, userId: matching.id } : mapped;
  });
}

function newClientId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function deriveReplies(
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

export async function hydrateWorkspaceRooms(
  store: ChatStore,
  api: ChatApi,
  options: {
    workspaceId: string;
    resetSession: boolean;
    isCancelled?: () => boolean;
  },
): Promise<{ roomIds: string[]; activeRoomId: string | null } | null> {
  const cancelled = () => options.isCancelled?.() === true;
  const cache = roomHistoryCache(api);
  const workspaceKey = (options.workspaceId || "").trim();
  const listedRooms = await getWorkspaceDirectory(api).listRooms(workspaceKey);
  if (cancelled()) return null;
  const workspaceChanged = cache.workspaceId !== null && cache.workspaceId !== workspaceKey;
  const resetCache = options.resetSession || cache.workspaceId === null || workspaceChanged;
  if (resetCache) {
    cache.generation += 1;
    cache.workspaceId = workspaceKey;
    cache.loadedRooms.clear();
    cache.inFlight.clear();
    cache.roomLastSeq.clear();
    cachedMessages.clear();
  }
  for (const room of listedRooms) {
    cache.roomLastSeq.set(room.id, room.lastSeq ?? 0);
  }
  const rooms = mapRooms(listedRooms, store.getContext().users);
  const ctx = store.getContext();
  const roomIds = new Set(rooms.map((room) => room.id));

  // Active-room choice uses metadata only (never requires all-room history):
  // preserve a valid previous selection on non-reset, else prefer a room with
  // history named general/design, then any room with history, then general/
  // design, then the first room.
  const hasHistory = (room: ApiRoom) => (room.lastSeq ?? 0) > 0;
  const isMessageRoom = (room: ApiRoom) => room.kind !== "forum" && room.kind !== "document";
  const named = (name: string) =>
    listedRooms.find((room) => room.id === name || room.name.toLowerCase() === name);
  const activeRoomId = (() => {
    if (!options.resetSession && ctx.activeRoomId && roomIds.has(ctx.activeRoomId)) {
      return ctx.activeRoomId;
    }
    const general = named("general");
    const design = named("design");
    return (
      (general && isMessageRoom(general) && hasHistory(general) ? general.id : undefined) ??
      (design && isMessageRoom(design) && hasHistory(design) ? design.id : undefined) ??
      listedRooms.find((room) => isMessageRoom(room) && hasHistory(room))?.id ??
      listedRooms.find(isMessageRoom)?.id ??
      general?.id ??
      design?.id ??
      rooms[0]?.id ??
      null
    );
  })();

  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: options.workspaceId,
    rooms,
    activeRoomId,
    resetSession: options.resetSession,
  });
  // Keep the full room directory in the search snapshot even before history
  // is lazily loaded (person/room/document local search results).
  writeSearchSnapshot(store);

  if (activeRoomId) {
    const loaded = await loadRoomHistory(store, api, activeRoomId, {
      isCancelled: cancelled,
    });
    if (cancelled()) return null;
    if (!loaded) {
      // Keep an empty room visible instead of stale seed messages.
      store.dispatch({
        type: "messages/hydrateFromRemote",
        messagesByRoom: { [activeRoomId]: [] },
      });
      writeSearchSnapshot(store);
    }
  }
  return {
    roomIds: rooms.map((room) => room.id),
    activeRoomId,
  };
}

export async function hydrateChatFromRemote(
  store: ChatStore,
  api: ChatApi,
  isCancelled: () => boolean,
): Promise<{ roomIds: string[]; userId: string } | null> {
  try {
    const directory = getWorkspaceDirectory(api);
    const [workspaceView, me] = await Promise.all([
      directory.list(),
      api.session.getMe().catch(() => null),
    ]);
    if (isCancelled()) return null;
    if (me) {
      const currentUser: ChatUser = {
        id: me.id,
        name: me.displayName || me.handle || me.id,
        handle: me.handle,
        role: me.team,
        presence: "online",
      };
      store.dispatch({
        type: "users/hydrateRemote",
        users: [currentUser],
        currentUserId: me.id,
      });
    }
    const workspaces = workspaceView.workspaces.map(toChatWorkspace);
    const activeWorkspaceId =
      workspaces.find((workspace) => workspace.id === workspaceView.activeWorkspaceId)?.id ??
      workspaces[0]?.id ??
      "";
    if (workspaces.length > 0) {
      store.dispatch({
        type: "workspaces/hydrateFromRemote",
        workspaces,
        ...(activeWorkspaceId ? { activeWorkspaceId } : {}),
      });
    }
    const scopedWorkspaceId = activeWorkspaceId || store.getContext().activeWorkspaceId;
    const hydrated = await hydrateWorkspaceRooms(store, api, {
      workspaceId: scopedWorkspaceId,
      resetSession: true,
      isCancelled,
    });
    if (!hydrated || isCancelled()) return null;
    const currentUser = store.getContext().seed.currentUser;
    return {
      roomIds: hydrated.roomIds,
      userId: currentUser?.id ?? me?.id ?? "",
    };
  } catch {
    return null;
  }
}

export function attachRemoteBridge(options: {
  store: ChatStore;
  api: ChatApi;
  userId: string;
  roomIds: string[];
  /** Optional injected realtime transport (tests / embedding). */
  realtime?: RemoteRealtimeHandle;
  /** Optional realtime factory override (tests / embedding). */
  realtimeFactory?: typeof createRemoteRealtime;
}): ChatRemoteBridge {
  const { store, api, userId } = options;
  let closed = false;
  let roomIds = [...new Set(options.roomIds)].slice(0, MAX_SUBSCRIBED_ROOMS);
  const knownMessages = cachedMessages;
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const presenceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const msgById = new Map<string, ApiMessage>();

  const refreshSearchSnapshot = () => {
    writeSearchSnapshot(store);
  };

  const localMessageById = (messageId: string): ChatMessage | undefined => {
    const ctx = store.getContext();
    for (const list of Object.values(ctx.messagesByRoom)) {
      const found = list.find((message) => message.id === messageId);
      if (found) return found;
    }
    for (const list of Object.values(ctx.repliesByParent)) {
      const found = list.find((message) => message.id === messageId);
      if (found) return found;
    }
    return undefined;
  };

  const applyApiMessage = (
    msg: ApiMessage,
    roomId: string,
    viewerNeutral = false,
  ): void => {
    const ctx = store.getContext();
    const byId = new Map<string, ApiMessage>([[msg.id, msg], ...msgById.entries()]);
    msgById.set(msg.id, msg);
    if (msg.replyToMessageId && !msgById.has(msg.replyToMessageId)) {
      // Look up parent from store to fill reply context text.
      const parent = ctx.messagesByRoom[roomId]?.find((m) => m.id === msg.replyToMessageId);
      if (parent) {
        msgById.set(msg.replyToMessageId, {
          id: parent.id,
          roomId,
          roomSeq: 0,
          senderId: parent.authorId,
          clientMessageId: "",
          kind: "text",
          text: parent.text,
          attachments: [],
          createdAt: parent.createdAt ?? new Date().toISOString(),
        });
      }
    }
    const chatMessage = toChatMessage(msg, ctx.users, byId);
    // Authoritative message snapshots always replace reactions/pinned state
    // ([] clears merged history); broadcast events carry mine=false for
    // everyone, so keep the caller's existing mine flag per emoji.
    let reactions = (msg.reactions ?? []).map((reaction) => ({
      emoji: reaction.emoji,
      count: reaction.count,
      mine: reaction.mine === true,
    }));
    if (viewerNeutral && reactions.length > 0) {
      const previous = localMessageById(msg.id);
      const mineByEmoji = new Map(
        (previous?.reactions ?? []).map((reaction) => [reaction.emoji, reaction.mine === true]),
      );
      reactions = reactions.map((reaction) => ({
        ...reaction,
        mine: mineByEmoji.get(reaction.emoji) === true,
      }));
    }
    chatMessage.reactions = reactions;
    chatMessage.pinned = msg.pinned === true;
    store.actions.applyRemoteMessage(msg.roomId || roomId, chatMessage);
    knownMessages.set(msg.id, msg);
    refreshSearchSnapshot();
    notifySearchInvalidated();
  };

  const notifyForumInvalidated = (roomId: string, postId?: string) => {
    try {
      window.dispatchEvent(
        new CustomEvent("chat:forum-invalidate", {
          detail: { roomId, ...(postId ? { postId } : {}) },
        }),
      );
    } catch {
      /* non-browser */
    }
  };

  const notifyDocumentInvalidated = (roomId: string) => {
    try {
      window.dispatchEvent(new CustomEvent("chat:document-invalidate", { detail: { roomId } }));
    } catch {
      /* non-browser */
    }
  };

  let presenceHandle: RemoteRealtimeHandle | null = null;

  const isCurrentRoom = (roomId: string): boolean => {
    const ctx = store.getContext();
    return roomId === ctx.activeRoomId || roomId === ctx.pendingRoomId;
  };

  const refreshPresenceNow = async (roomId: string) => {
    try {
      const res = await api.realtime.getPresence({ roomId });
      if (closed) return;
      for (const uid of res.userIds) {
        store.actions.setPresence(uid, "online");
      }
    } catch {
      /* presence is best-effort */
    }
  };

  const schedulePresence = (roomId: string) => {
    if (!isCurrentRoom(roomId)) return;
    const existing = presenceTimers.get(roomId);
    if (existing) clearTimeout(existing);
    presenceTimers.set(
      roomId,
      setTimeout(() => {
        presenceTimers.delete(roomId);
        if (!closed && isCurrentRoom(roomId)) void refreshPresenceNow(roomId);
      }, PRESENCE_DEBOUNCE_MS),
    );
  };

  const refreshActivePresence = async () => {
    const roomId = store.getContext().activeRoomId;
    if (closed || !roomId) return;
    await refreshPresenceNow(roomId);
  };

  const scheduleTypingClear = (roomId: string, typingUserId: string) => {
    const key = `${roomId}:${typingUserId}`;
    const existing = typingTimers.get(key);
    if (existing) clearTimeout(existing);
    typingTimers.set(
      key,
      setTimeout(() => {
        typingTimers.delete(key);
        if (!closed) store.actions.setTyping(roomId, false, typingUserId);
      }, TYPING_CLEAR_MS),
    );
  };

  const clearTyping = (roomId: string, typingUserId: string) => {
    const key = `${roomId}:${typingUserId}`;
    const existing = typingTimers.get(key);
    if (existing) clearTimeout(existing);
    typingTimers.delete(key);
  };

  let refreshRoomsTask: Promise<void> | null = null;
  const refreshRooms = (): Promise<void> => {
    if (refreshRoomsTask) return refreshRoomsTask;
    const task = (async () => {
      try {
        const workspaceId = store.getContext().activeWorkspaceId;
        const hydrated = await hydrateWorkspaceRooms(store, api, {
          workspaceId,
          resetSession: false,
          isCancelled: () => closed,
        });
        if (!hydrated || closed) return;
        roomIds = hydrated.roomIds.slice(0, MAX_SUBSCRIBED_ROOMS);
        presenceHandle?.setRooms(roomIds);
      } catch {
        /* keep current rooms */
      }
    })().finally(() => {
      if (refreshRoomsTask === task) refreshRoomsTask = null;
    });
    refreshRoomsTask = task;
    return task;
  };

  const markReadNow = (roomId?: string) => {
    const ctx = store.getContext();
    const target = roomId ?? ctx.activeRoomId;
    if (!target) return;
    store.actions.markRead(target);
    const list = ctx.messagesByRoom[target] ?? [];
    const lastSeq = list.reduce((max, m) => Math.max(max, m.roomSeq ?? 0), 0);
    if (lastSeq > 0) {
      void api.rooms.markRead({ roomId: target, upToSeq: lastSeq }).catch(() => {});
    }
  };

  const syncDirectory = async (options: {
    activeWorkspaceId?: string;
    resetSession?: boolean;
  } = {}): Promise<void> => {
    const view = await getWorkspaceDirectory(api).list();
    if (closed) return;
    const workspaces = view.workspaces.map(toChatWorkspace);
    const previousActive = store.getContext().activeWorkspaceId;
    const requested = options.activeWorkspaceId ?? view.activeWorkspaceId;
    const activeId =
      workspaces.find((workspace) => workspace.id === requested)?.id ??
      workspaces.find((workspace) => workspace.id === previousActive)?.id ??
      workspaces[0]?.id ??
      previousActive;
    if (workspaces.length > 0) {
      store.dispatch({
        type: "workspaces/hydrateFromRemote",
        workspaces,
        activeWorkspaceId: activeId,
      });
    }
    const reset = options.resetSession ?? activeId !== previousActive;
    if (reset) {
      knownMessages.clear();
      msgById.clear();
    }
    const hydrated = await hydrateWorkspaceRooms(store, api, {
      workspaceId: activeId,
      resetSession: reset,
      isCancelled: () => closed,
    });
    if (!hydrated || closed) return;
    roomIds = hydrated.roomIds.slice(0, MAX_SUBSCRIBED_ROOMS);
    presenceHandle?.setRooms(roomIds);
    if (reset) {
      refreshSearchSnapshot();
      markReadNow(hydrated.activeRoomId ?? undefined);
    }
    // Presence is only refreshed for the active room; resubscribes for other
    // rooms stay silent.
    void refreshActivePresence();
  };

  const applyEvent = (event: RealtimeEvent) => {
    if (closed) return;
    switch (event.kind) {
      case "message.created":
      case "message.edited":
        applyApiMessage(event.message, event.roomId, true);
        break;
      case "message.deleted": {
        store.actions.deleteRemoteMessage(event.roomId, event.messageId);
        const prev = knownMessages.get(event.messageId);
        if (prev) {
          knownMessages.set(event.messageId, {
            ...prev,
            deletedAt: new Date(event.deletedAtMs || event.atMs).toISOString(),
          });
        }
        refreshSearchSnapshot();
        notifySearchInvalidated();
        break;
      }
      case "room.updated": {
        const mapped = mapRoom(event.room);
        store.dispatch({ type: "rooms/upsertRemote", room: mapped });
        getWorkspaceDirectory(api).upsertRoom(
          store.getContext().activeWorkspaceId,
          event.room,
        );
        if (!roomIds.includes(mapped.id)) {
          roomIds = [...roomIds, mapped.id];
          presenceHandle?.setRooms(roomIds);
        }
        break;
      }
      case "forum.post":
        if (event.post.authorId !== userId) notifyForumInvalidated(event.roomId);
        break;
      case "forum.comment":
        if (event.comment.authorId !== userId) {
          notifyForumInvalidated(event.roomId, event.comment.postId);
        }
        break;
      case "forum.vote":
        if (event.vote.actorId !== userId) {
          notifyForumInvalidated(event.roomId, event.vote.postId || undefined);
        }
        break;
      case "document.updated":
        notifyDocumentInvalidated(event.roomId);
        break;
      case "typing.updated": {
        if (!event.userId || event.userId === userId) break;
        if (event.typing) {
          store.actions.setTyping(event.roomId, true, event.userId);
          scheduleTypingClear(event.roomId, event.userId);
        } else {
          clearTyping(event.roomId, event.userId);
          store.actions.setTyping(event.roomId, false, event.userId);
        }
        break;
      }
      case "presence.updated": {
        for (const uid of event.userIds) store.actions.setPresence(uid, "online");
        break;
      }
      case "session.revoked": {
        const revokedSessionId = event.sessionId;
        const redirectIfCurrent = (current: string | undefined) => {
          if (closed) return;
          if (!current || revokedSessionId === current) {
            setAuthToken(null);
            try {
              window.location.assign("/login/");
            } catch {
              /* ignore */
            }
          }
        };
        void import("~/data/auth/qwik")
          .then((mod) =>
            redirectIfCurrent(mod.getAuthController().getSnapshot().session?.sessionId),
          )
          .catch(() => redirectIfCurrent(undefined));
        break;
      }
      case "membership.changed":
        getWorkspaceDirectory(api).invalidateRooms();
        void refreshRooms();
        break;
      default:
        break;
    }
  };

  const realtime = options.realtime ?? (options.realtimeFactory ?? createRemoteRealtime)({
    userId,
    rooms: roomIds,
    fetchGrant: getRealtimeGrant,
    callbacks: {
      onEvent: applyEvent,
      onStatus(status, info) {
        if (closed) return;
        if (status === "connected") {
          store.actions.setConnectionState("connected");
          if (info.reconnect) {
            void hydrateChatFromRemote(store, api, () => closed).then((result) => {
              if (result) {
                presenceHandle?.setRooms(result.roomIds);
                if (!closed) void refreshActivePresence();
              }
            });
          }
        } else if (status === "reconnecting" || status === "connecting") {
          store.actions.setConnectionState("reconnecting");
        } else if (status === "offline") {
          store.actions.setConnectionState("offline");
        }
      },
      onPresenceInvalidated(roomId) {
        if (!isCurrentRoom(roomId)) return;
        schedulePresence(roomId);
      },
    },
  });
  presenceHandle = realtime;
  let directorySyncTail: Promise<void> = Promise.resolve();
  const onDirectoryEvent = () => {
    if (closed) return;
    const run = directorySyncTail.then(() => syncDirectory());
    directorySyncTail = run.catch(() => {});
    void run.catch(() => {});
  };
  if (typeof window !== "undefined") {
    window.addEventListener(WORKSPACE_DIRECTORY_EVENT, onDirectoryEvent);
  }

  const bridge: ChatRemoteBridge = {
    async selectWorkspace(workspaceId) {
      try {
        await getWorkspaceDirectory(api).select({ workspaceId });
        if (closed) return;
        await syncDirectory({ activeWorkspaceId: workspaceId, resetSession: true });
        if (closed) return;
        const name =
          store.getContext().seed.workspaces.find((workspace) => workspace.id === workspaceId)
            ?.name ?? "workspace";
        store.actions.setToast(`Switched to ${name}`);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Workspace switch failed",
        );
      }
    },
    async createWorkspace(name, initials) {
      try {
        const directory = getWorkspaceDirectory(api);
        const res = await directory.create({
          name,
          ...(initials ? { initials } : {}),
        });
        if (closed) return;
        await syncDirectory({
          ...(res.workspace?.id ? { activeWorkspaceId: res.workspace.id } : {}),
          resetSession: true,
        });
        if (closed) return;
        store.actions.setToast(
          `Created workspace ${res.workspace?.name ?? name.trim()}`,
        );
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Workspace creation failed",
        );
      }
    },
    async createRoom(name, options = {}) {
      const kindMap: Record<string, "group" | "direct" | "forum" | "document"> = {
        text: "group",
        voice: "group",
        dm: "direct",
        forum: "forum",
        document: "document",
      };
      try {
        const workspaceId = store.getContext().activeWorkspaceId;
        const room = await api.rooms.createRoom({
          kind: kindMap[options.kind ?? "text"] ?? "group",
          name,
          topic: options.topic ?? "",
          memberIds: options.memberIds ?? [],
          clientRequestId: newClientId(),
          workspaceId,
        });
        if (closed) return;
        getWorkspaceDirectory(api).invalidateRooms(workspaceId);
        await refreshRooms();
        if (closed) return;
        markRoomPrefetched(room.id);
        store.actions.selectRoom(room.id);
        store.actions.setToast(
          options.kind === "dm" ? `Opened @${name}` : `Created #${name}`,
        );
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Room creation failed",
        );
      }
    },
    async sendMessage(roomId, text, attachment) {
      try {
        const kind = attachment
          ? attachment.kind === "image"
            ? "image"
            : "file"
          : "text";
        const msg = await api.messages.sendMessage({
          roomId,
          clientMessageId: newClientId(),
          kind,
          text,
          attachmentIds: attachment ? [attachment.id] : undefined,
        });
        if (closed) return;
        applyApiMessage(msg, roomId);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Message failed to send",
        );
      }
    },
    async sendReply(parentId, text) {
      const ctx = store.getContext();
      let roomId = ctx.activeRoomId ?? "";
      for (const [rid, list] of Object.entries(ctx.messagesByRoom)) {
        if (list.some((m) => m.id === parentId)) {
          roomId = rid;
          break;
        }
      }
      if (!roomId) return;
      try {
        const msg = await api.messages.sendMessage({
          roomId,
          clientMessageId: newClientId(),
          kind: "text",
          text,
          replyToMessageId: parentId,
        });
        if (closed) return;
        applyApiMessage(msg, roomId);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Reply failed to send",
        );
      }
    },
    async editMessage(messageId, text) {
      try {
        const msg = await api.messages.editMessage({
          messageId,
          text,
          clientRequestId: newClientId(),
        });
        if (closed) return;
        applyApiMessage(msg, msg.roomId);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Edit failed",
        );
      }
    },
    async deleteMessage(messageId) {
      try {
        await api.messages.deleteMessage({
          messageId,
          clientRequestId: newClientId(),
        });
        if (closed) return;
        store.actions.deleteRemoteMessage("", messageId);
        const prev = knownMessages.get(messageId);
        if (prev) {
          knownMessages.set(messageId, {
            ...prev,
            deletedAt: new Date().toISOString(),
          });
          refreshSearchSnapshot();
          notifySearchInvalidated();
        }
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Delete failed",
        );
      }
    },
    async toggleReaction(messageId, emoji) {
      if (!localMessageById(messageId)) return;
      // Optimistic local toggle; the RPC response is authoritative.
      store.actions.toggleReaction(messageId, emoji);
      try {
        const res = await api.messages.toggleMessageReaction({ messageId, emoji });
        if (closed) return;
        applyApiMessage(res.message, res.message.roomId);
      } catch (error) {
        if (closed) return;
        if (localMessageById(messageId)) store.actions.toggleReaction(messageId, emoji);
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Reaction failed",
        );
      }
    },
    async togglePin(messageId) {
      const local = localMessageById(messageId);
      if (!local) return;
      store.actions.togglePin(messageId);
      const pinned = !local.pinned;
      try {
        const res = await api.messages.pinMessage({ messageId, pinned });
        if (closed) return;
        applyApiMessage(res.message, res.message.roomId);
      } catch (error) {
        if (closed) return;
        if (localMessageById(messageId)) store.actions.togglePin(messageId);
        store.actions.setToast(
          error instanceof Error && error.message ? error.message : "Pin failed",
        );
      }
    },
    async sendTyping(roomId, typing) {
      try {
        await api.realtime.sendTyping({ roomId, typing });
      } catch {
        /* typing is best-effort */
      }
    },
    markRead(roomId) {
      markReadNow(roomId);
    },
    async selectRoom(roomId) {
      const target = roomId.trim();
      if (!target) return;
      const loaded = await loadRoomHistory(store, api, target, {
        isCancelled: () => closed,
      });
      if (closed || !isCurrentRoom(target)) return;
      if (loaded) {
        markReadNow(target);
        notifySearchInvalidated();
      }
      await refreshPresenceNow(target);
    },
    async refreshPresence(roomId) {
      if (!isCurrentRoom(roomId)) return;
      await refreshPresenceNow(roomId);
    },
    dispose() {
      if (closed) return;
      closed = true;
      for (const timer of typingTimers.values()) clearTimeout(timer);
      typingTimers.clear();
      for (const timer of presenceTimers.values()) clearTimeout(timer);
      presenceTimers.clear();
      if (typeof window !== "undefined") {
        window.removeEventListener(WORKSPACE_DIRECTORY_EVENT, onDirectoryEvent);
      }
      realtime.disconnect();
    },
  };
  return bridge;
}

function notifySearchInvalidated(): void {
  try {
    window.dispatchEvent(new CustomEvent("chat:search-invalidate"));
  } catch {
    /* non-browser */
  }
}

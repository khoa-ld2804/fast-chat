/* Attaches a chat store to the live backend: wires realtime subscriptions and
 * event application, presence/typing timers, workspace directory sync, search
 * snapshot refreshes, and returns the bridge action surface. */
import type { ChatStore } from "~/core/chat/store";
import type { ChatMessage } from "~/core/chat/types";
import type { ChatApi, Message as ApiMessage } from "~/core/api/types";
import type { RealtimeEvent } from "~/core/realtime/events.ts";
import {
  createRemoteRealtime,
  type RemoteRealtimeHandle,
} from "~/data/realtime/remote";
import { getRealtimeGrant } from "~/data/api/remote";
import { setAuthToken } from "~/data/api/remote-config";
import { WORKSPACE_DIRECTORY_EVENT } from "~/data/workspace/storage";
import { getWorkspaceDirectory } from "~/data/workspace/directory-store";
import { createBridgeActions } from "./actions";
import { hydrateChatFromRemote, hydrateWorkspaceRooms } from "./hydrate";
import {
  cachedMessages,
  MAX_SUBSCRIBED_ROOMS,
  notifySearchInvalidated,
  PRESENCE_DEBOUNCE_MS,
  TYPING_CLEAR_MS,
  writeSearchSnapshot,
} from "./history";
import { mapRoom, toChatMessage, toChatWorkspace } from "./mapping";
import type { ChatRemoteBridge } from "./types";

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
    const byId = new Map<string, ApiMessage>([
      [msg.id, msg],
      ...msgById.entries(),
    ]);
    msgById.set(msg.id, msg);
    if (msg.replyToMessageId && !msgById.has(msg.replyToMessageId)) {
      // Look up parent from store to fill reply context text.
      const parent = ctx.messagesByRoom[roomId]?.find(
        (m) => m.id === msg.replyToMessageId,
      );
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
        (previous?.reactions ?? []).map((reaction) => [
          reaction.emoji,
          reaction.mine === true,
        ]),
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
      window.dispatchEvent(
        new CustomEvent("chat:document-invalidate", { detail: { roomId } }),
      );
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
      void api.rooms
        .markRead({ roomId: target, upToSeq: lastSeq })
        .catch(() => {});
    }
  };

  const syncDirectory = async (
    options: {
      activeWorkspaceId?: string;
      resetSession?: boolean;
    } = {},
  ): Promise<void> => {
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
        if (event.post.authorId !== userId)
          notifyForumInvalidated(event.roomId);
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
        for (const uid of event.userIds)
          store.actions.setPresence(uid, "online");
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
            redirectIfCurrent(
              mod.getAuthController().getSnapshot().session?.sessionId,
            ),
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

  const realtime =
    options.realtime ??
    (options.realtimeFactory ?? createRemoteRealtime)({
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
              void hydrateChatFromRemote(store, api, () => closed).then(
                (result) => {
                  if (result) {
                    presenceHandle?.setRooms(result.roomIds);
                    if (!closed) void refreshActivePresence();
                  }
                },
              );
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

  const cleanup = () => {
    for (const timer of typingTimers.values()) clearTimeout(timer);
    typingTimers.clear();
    for (const timer of presenceTimers.values()) clearTimeout(timer);
    presenceTimers.clear();
    if (typeof window !== "undefined") {
      window.removeEventListener(WORKSPACE_DIRECTORY_EVENT, onDirectoryEvent);
    }
    realtime.disconnect();
  };

  return createBridgeActions({
    store,
    api,
    knownMessages,
    isClosed: () => closed,
    markClosed: () => {
      closed = true;
    },
    cleanup,
    syncDirectory,
    refreshRooms,
    applyApiMessage,
    localMessageById,
    markReadNow,
    isCurrentRoom,
    refreshPresenceNow,
    refreshSearchSnapshot,
  });
}

/* Initial remote hydration: workspace/room directory into the store and lazy
 * active-room history, plus full chat bootstrap from workspace/session APIs. */
import type { ChatStore } from "~/core/chat/store";
import type { ChatUser } from "~/core/chat/types";
import type { ChatApi, Room as ApiRoom } from "~/core/api/types";
import { getWorkspaceDirectory } from "~/data/workspace/directory-store";
import {
  cachedMessages,
  loadRoomHistory,
  roomHistoryCache,
  writeSearchSnapshot,
} from "./history";
import { mapRooms, toChatWorkspace } from "./mapping";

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
  const workspaceChanged =
    cache.workspaceId !== null && cache.workspaceId !== workspaceKey;
  const resetCache =
    options.resetSession || cache.workspaceId === null || workspaceChanged;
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
  const isMessageRoom = (room: ApiRoom) =>
    room.kind !== "forum" && room.kind !== "document";
  const named = (name: string) =>
    listedRooms.find(
      (room) => room.id === name || room.name.toLowerCase() === name,
    );
  const activeRoomId = (() => {
    if (
      !options.resetSession &&
      ctx.activeRoomId &&
      roomIds.has(ctx.activeRoomId)
    ) {
      return ctx.activeRoomId;
    }
    const general = named("general");
    const design = named("design");
    return (
      (general && isMessageRoom(general) && hasHistory(general)
        ? general.id
        : undefined) ??
      (design && isMessageRoom(design) && hasHistory(design)
        ? design.id
        : undefined) ??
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
      workspaces.find(
        (workspace) => workspace.id === workspaceView.activeWorkspaceId,
      )?.id ??
      workspaces[0]?.id ??
      "";
    if (workspaces.length > 0) {
      store.dispatch({
        type: "workspaces/hydrateFromRemote",
        workspaces,
        ...(activeWorkspaceId ? { activeWorkspaceId } : {}),
      });
    }
    const scopedWorkspaceId =
      activeWorkspaceId || store.getContext().activeWorkspaceId;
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

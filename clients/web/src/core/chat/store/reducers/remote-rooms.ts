/* Reducer slice for remote workspace/room catalog hydration and upsert/remove
 * events coming from the backend bridge. */
import { findDesignRoom, findRoom, type ChatContext } from "../../context";
import type { ChatEvent } from "../../events";
import { categoriesForRooms, categoryLabelForKind } from "../helpers/rooms";
import type { ChatRoom, ChatWorkspace } from "../../types";

export function reduceRemoteRoomEvents(
  ctx: ChatContext,
  event: ChatEvent,
): ChatContext {
  switch (event.type) {
    case "workspaces/hydrateFromRemote": {
      const seen = new Set<string>();
      const workspaces: ChatWorkspace[] = [];
      for (const workspace of event.workspaces) {
        if (workspaces.length >= 50) break;
        if (!workspace.id || seen.has(workspace.id)) continue;
        seen.add(workspace.id);
        workspaces.push(workspace);
      }
      if (workspaces.length === 0) return ctx;
      const requested = event.activeWorkspaceId;
      const existing = ctx.activeWorkspaceId;
      const activeId = workspaces.some(
        (workspace) => workspace.id === requested,
      )
        ? requested!
        : workspaces.some((workspace) => workspace.id === existing)
          ? existing
          : workspaces[0]!.id;
      const active = workspaces.find((workspace) => workspace.id === activeId)!;
      return {
        ...ctx,
        activeWorkspaceId: activeId,
        seed: { ...ctx.seed, workspaces, workspaceName: active.name },
      };
    }

    case "rooms/replaceActive": {
      if (event.workspaceId !== ctx.activeWorkspaceId) return ctx;
      const seen = new Set<string>();
      const rooms = event.rooms.filter((room) => {
        if (!room.id || seen.has(room.id)) return false;
        seen.add(room.id);
        return true;
      });
      const categories = categoriesForRooms(rooms);
      const roomIds = new Set(rooms.map((room) => room.id));
      const defaultRoomId =
        rooms.find((room) => room.id === "general")?.id ??
        rooms.find((room) => room.id === "design")?.id ??
        rooms[0]?.id ??
        null;
      const activeRoomId =
        event.activeRoomId && roomIds.has(event.activeRoomId)
          ? event.activeRoomId
          : ctx.activeRoomId &&
              roomIds.has(ctx.activeRoomId) &&
              !event.resetSession
            ? ctx.activeRoomId
            : defaultRoomId;
      const reset = event.resetSession === true;
      const seed = {
        ...ctx.seed,
        rooms,
        categories,
        ...(reset
          ? {
              messages: {},
              threadReplies: {},
              threads: [],
              threadCount: 0,
              mentionCount: 0,
              pinnedCount: 0,
              primaryThreadParentId: null,
            }
          : {}),
      };
      if (!reset) {
        return {
          ...ctx,
          seed,
          activeRoomId,
          ...(activeRoomId ? {} : { pendingRoomId: null }),
        };
      }
      return {
        ...ctx,
        seed,
        activeRoomId,
        pendingRoomId: null,
        connectedVoiceRoomId: null,
        threadOpen: false,
        activeThreadParentId: null,
        replyTarget: null,
        replyTargetId: null,
        detailsOpen: false,
        roomOverrides: {},
        messagesByRoom: {},
        repliesByParent: {},
        threads: [],
        typingByRoom: {},
        draftsByRoom: {},
      };
    }

    case "rooms/hydrateFromRemote": {
      const incoming = new Map(event.rooms.map((room) => [room.id, room]));
      if (incoming.size === 0) return ctx;
      const seen = new Set<string>();
      const categories = ctx.seed.categories.map((cat) => ({
        ...cat,
        rooms: cat.rooms.map((room) => {
          const remote = incoming.get(room.id);
          if (!remote) return room;
          seen.add(room.id);
          return {
            ...room,
            name: remote.name,
            kind: remote.kind,
            ...(remote.topic ? { topic: remote.topic } : {}),
          };
        }),
      }));
      const missing = event.rooms.filter((room) => !seen.has(room.id));
      if (missing.length > 0) {
        for (const room of missing) {
          const label =
            room.kind === "forum"
              ? "Forums"
              : room.kind === "document"
                ? "Documents"
                : room.kind === "dm"
                  ? "Direct Messages"
                  : "Channels";
          let cat = categories.find(
            (c) => c.label.toLowerCase() === label.toLowerCase(),
          );
          if (!cat) {
            cat = {
              id: `cat-remote-${label.toLowerCase().replace(/\s+/g, "-")}`,
              label,
              rooms: [],
            };
            categories.push(cat);
          }
          cat.rooms.push(room);
        }
      }
      const rooms = ctx.seed.rooms.map((room) => {
        const remote = incoming.get(room.id);
        return remote
          ? {
              ...room,
              name: remote.name,
              kind: remote.kind,
              ...(remote.topic ? { topic: remote.topic } : {}),
            }
          : room;
      });
      for (const room of missing) {
        if (!rooms.some((r) => r.id === room.id)) rooms.push(room);
      }
      return {
        ...ctx,
        seed: { ...ctx.seed, rooms, categories },
      };
    }
    case "rooms/upsertRemote": {
      const room = event.room;
      if (!room.id) return ctx;
      const existing = findRoom(ctx.seed, room.id);
      if (existing) {
        const update = (r: ChatRoom): ChatRoom =>
          r.id === room.id
            ? {
                ...r,
                name: room.name || r.name,
                kind: room.kind,
                ...(room.topic !== undefined ? { topic: room.topic } : {}),
              }
            : r;
        return {
          ...ctx,
          seed: {
            ...ctx.seed,
            rooms: ctx.seed.rooms.map(update),
            categories: ctx.seed.categories.map((c) => ({
              ...c,
              rooms: c.rooms.map(update),
            })),
          },
        };
      }
      const label = categoryLabelForKind(room.kind);
      const categories = ctx.seed.categories.some((c) => c.label === label)
        ? ctx.seed.categories.map((c) =>
            c.label === label ? { ...c, rooms: [...c.rooms, room] } : c,
          )
        : [
            ...ctx.seed.categories,
            { id: `cat-remote-${label.toLowerCase()}`, label, rooms: [room] },
          ];
      return {
        ...ctx,
        seed: {
          ...ctx.seed,
          rooms: [...ctx.seed.rooms.filter((r) => r.id !== room.id), room],
          categories,
        },
      };
    }

    case "rooms/removeRemote": {
      const roomId = event.roomId;
      const existed =
        ctx.seed.rooms.some((r) => r.id === roomId) ||
        ctx.seed.categories.some((c) => c.rooms.some((r) => r.id === roomId));
      if (!existed) return ctx;
      const messagesByRoom = { ...ctx.messagesByRoom };
      delete messagesByRoom[roomId];
      const seed = {
        ...ctx.seed,
        rooms: ctx.seed.rooms.filter((r) => r.id !== roomId),
        categories: ctx.seed.categories.map((c) => ({
          ...c,
          rooms: c.rooms.filter((r) => r.id !== roomId),
        })),
      };
      const activeRoomId =
        ctx.activeRoomId === roomId
          ? (findDesignRoom(seed)?.id ?? null)
          : ctx.activeRoomId;
      return { ...ctx, seed, messagesByRoom, activeRoomId };
    }
  }
  return ctx;
}

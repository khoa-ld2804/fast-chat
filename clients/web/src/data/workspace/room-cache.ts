/* Single-flight, workspace-scoped room directory cache. One 200-room cursor
 * walk per workspace; concurrent loads share it, mutations clear the
 * affected workspace so the next read sees fresh rooms. */
import type { Room } from "../../core/api/types";

export const WORKSPACE_ROOM_PAGE_SIZE = 200;

export interface WorkspaceRoomPage {
  rooms: Room[];
  nextCursor?: string;
}

export type WorkspaceRoomPageLoader = (
  workspaceId: string,
  cursor: string,
) => Promise<WorkspaceRoomPage>;

export interface WorkspaceRoomCache {
  /** All rooms for a workspace (cached after first successful load). */
  list(workspaceId: string): Promise<Room[]>;
  /** Drops a workspace cache (or all) after channel/room mutations. */
  invalidate(workspaceId?: string): void;
  /** Keeps a cached workspace list current after a room event. */
  upsert(workspaceId: string, room: Room): void;
}

interface RoomCacheEntry {
  rooms?: Room[];
  inFlight?: Promise<Room[]>;
  generation: number;
}

export function createWorkspaceRoomCache(
  loadPage: WorkspaceRoomPageLoader,
): WorkspaceRoomCache {
  const entries = new Map<string, RoomCacheEntry>();

  const entryFor = (key: string): RoomCacheEntry => {
    let entry = entries.get(key);
    if (!entry) {
      entry = { generation: 0 };
      entries.set(key, entry);
    }
    return entry;
  };

  const fetchAll = async (workspaceId: string): Promise<Room[]> => {
    const rooms: Room[] = [];
    let cursor = "";
    for (let page = 0; page < 50; page += 1) {
      const res = await loadPage(workspaceId, cursor);
      rooms.push(...res.rooms);
      if (!res.nextCursor || res.nextCursor === cursor) break;
      cursor = res.nextCursor;
    }
    return rooms;
  };

  return {
    list(workspaceId: string): Promise<Room[]> {
      const key = workspaceId.trim();
      const entry = entryFor(key);
      if (entry.rooms) return Promise.resolve(entry.rooms);
      if (entry.inFlight) return entry.inFlight;
      const generation = entry.generation;
      const run = fetchAll(key).then(
        (rooms) => {
          if (entry.generation === generation) {
            entry.rooms = rooms;
            entry.inFlight = undefined;
          }
          return rooms;
        },
        (error: unknown) => {
          if (entry.generation === generation) entry.inFlight = undefined;
          throw error;
        },
      );
      entry.inFlight = run;
      return run;
    },

    invalidate(workspaceId?: string): void {
      const targets =
        workspaceId === undefined
          ? [...entries.values()]
          : [entries.get(workspaceId.trim())].filter(
              (entry): entry is RoomCacheEntry => entry !== undefined,
            );
      for (const entry of targets) {
        entry.generation += 1;
        entry.rooms = undefined;
        entry.inFlight = undefined;
      }
    },

    upsert(workspaceId: string, room: Room): void {
      const entry = entries.get(workspaceId.trim());
      if (!entry?.rooms) return;
      const index = entry.rooms.findIndex((item) => item.id === room.id);
      if (index >= 0) entry.rooms[index] = room;
      else entry.rooms.push(room);
    },
  };
}

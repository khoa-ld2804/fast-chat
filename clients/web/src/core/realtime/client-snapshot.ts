/* Read-only snapshot projection for the realtime client.
 * Owned by core/realtime; pure TS with no DOM/Qwik access. */

import type { RealtimeCursor } from "./protocol.ts";
import type {
  PresenceSnapshot,
  RealtimeConnectionStatus,
  RealtimeLogEntry,
  RealtimeSnapshot,
} from "./client-types.ts";

export interface SnapshotSource {
  status: RealtimeConnectionStatus;
  activeChannels: ReadonlySet<string>;
  desiredRooms: readonly string[];
  cursors: ReadonlyMap<string, RealtimeCursor>;
  presence: ReadonlyMap<string, PresenceSnapshot>;
  typing: ReadonlyMap<string, ReadonlyMap<string, number>>;
  logEntries: readonly RealtimeLogEntry[];
  gaps: ReadonlyMap<string, number>;
  catchUpCount: number;
  reconnectCount: number;
}

export function buildRealtimeSnapshot(
  source: SnapshotSource,
): RealtimeSnapshot {
  const cursors: Record<string, RealtimeCursor> = {};
  for (const [channel, cursor] of source.cursors) {
    cursors[channel] = { ...cursor };
  }
  const presence: Record<string, PresenceSnapshot> = {};
  for (const roomId of [...source.presence.keys()].sort()) {
    const entry = source.presence.get(roomId)!;
    presence[roomId] = { ...entry, userIds: [...entry.userIds] };
  }
  const typing: Record<string, string[]> = {};
  for (const roomId of [...source.typing.keys()].sort()) {
    const users = source.typing.get(roomId)!;
    if (users.size > 0) typing[roomId] = [...users.keys()].sort();
  }
  const gaps: Record<string, number> = {};
  for (const [channel, count] of source.gaps) gaps[channel] = count;
  return {
    status: source.status,
    subscriptions: [...source.activeChannels],
    rooms: [...source.desiredRooms],
    cursors,
    presence,
    typing,
    log: source.logEntries.slice(),
    gaps,
    catchUpCount: source.catchUpCount,
    reconnectCount: source.reconnectCount,
  };
}

/* Preview room-loading simulation.
 *
 * The live client will read rooms from cache/network with hover/focus prefetch.
 * Preview always simulates a short fetch (`ROOM_LOAD_MS`) so the pending channel
 * row + message-pane cue are visible and testable. A future prefetch worker can
 * call `markRoomPrefetched(roomId)` so ready rooms switch instantly; today the
 * cache stays empty and every switch shows the brief loading state.
 */

export const ROOM_LOAD_MS = 200;

const prefetchedRooms = new Set<string>();

/** Future hover/focus prefetch hook: mark a room ready for an instant switch. */
export function markRoomPrefetched(roomId: string): void {
  prefetchedRooms.add(roomId);
}

export function isRoomPrefetched(roomId: string): boolean {
  return prefetchedRooms.has(roomId);
}

export function resetRoomPrefetchCache(): void {
  prefetchedRooms.clear();
}

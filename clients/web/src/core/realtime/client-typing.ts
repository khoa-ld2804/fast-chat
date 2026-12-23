/* Typing-presence map operations and expiry for the realtime client.
 * Owned by core/realtime; pure TS with no DOM/Qwik access. */

export type TypingByRoom = Map<string, Map<string, number>>;

export function recordTypingUser(
  typing: TypingByRoom,
  roomId: string,
  userId: string,
  expiresAt: number,
): void {
  const users = typing.get(roomId) ?? new Map<string, number>();
  users.set(userId, expiresAt);
  typing.set(roomId, users);
}

export function removeTypingUser(
  typing: TypingByRoom,
  roomId: string,
  userId: string,
): void {
  const users = typing.get(roomId);
  if (!users) return;
  users.delete(userId);
  if (users.size === 0) typing.delete(roomId);
}

export function soonestTypingExpiry(typing: TypingByRoom): number {
  let soonest = Infinity;
  for (const users of typing.values()) {
    for (const expiresAt of users.values()) {
      if (expiresAt < soonest) soonest = expiresAt;
    }
  }
  return soonest;
}

export function expireTypingUsers(typing: TypingByRoom, now: number): boolean {
  let changed = false;
  for (const [roomId, users] of typing) {
    for (const [userId, expiresAt] of users) {
      if (expiresAt <= now) {
        users.delete(userId);
        changed = true;
      }
    }
    if (users.size === 0) typing.delete(roomId);
  }
  return changed;
}

/* Realtime channel naming + subscription limits (proto/chat/v1/events.proto).
 * Room-scoped payloads travel on `room:<room_id>`, own-device payloads on
 * `user:<user_id>`. Pure TS, no DOM/Qwik. */

export const ROOM_CHANNEL_PREFIX = "room:";
export const USER_CHANNEL_PREFIX = "user:";
export const PROJECT_CHANNEL_PREFIX = "project:";
/** SubscribeRequest allows 1..200 distinct room ids per subscription. */
export const MAX_SUBSCRIBED_ROOMS = 200;
/** Up to 50 project channels per session in addition to room channels. */
export const MAX_SUBSCRIBED_PROJECTS = 50;
export const MAX_CHANNEL_ID_LENGTH = 128;

export type ChannelScope = "room" | "user" | "project";

export interface ParsedChannel {
  scope: ChannelScope;
  id: string;
}

export function isValidChannelId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_CHANNEL_ID_LENGTH &&
    value === value.trim() &&
    !/\s/.test(value)
  );
}

export function roomChannel(roomId: string): string {
  if (!isValidChannelId(roomId)) {
    throw new TypeError("Invalid realtime room id");
  }
  return `${ROOM_CHANNEL_PREFIX}${roomId}`;
}

export function userChannel(userId: string): string {
  if (!isValidChannelId(userId)) {
    throw new TypeError("Invalid realtime user id");
  }
  return `${USER_CHANNEL_PREFIX}${userId}`;
}

export function projectChannel(projectId: string): string {
  if (!isValidChannelId(projectId)) {
    throw new TypeError("Invalid realtime project id");
  }
  return `${PROJECT_CHANNEL_PREFIX}${projectId}`;
}

export function parseChannel(channel: unknown): ParsedChannel | null {
  if (typeof channel !== "string") return null;
  if (channel.startsWith(ROOM_CHANNEL_PREFIX)) {
    const id = channel.slice(ROOM_CHANNEL_PREFIX.length);
    return isValidChannelId(id) ? { scope: "room", id } : null;
  }
  if (channel.startsWith(USER_CHANNEL_PREFIX)) {
    const id = channel.slice(USER_CHANNEL_PREFIX.length);
    return isValidChannelId(id) ? { scope: "user", id } : null;
  }
  if (channel.startsWith(PROJECT_CHANNEL_PREFIX)) {
    const id = channel.slice(PROJECT_CHANNEL_PREFIX.length);
    return isValidChannelId(id) ? { scope: "project", id } : null;
  }
  return null;
}

/**
 * Validate + dedupe room ids while preserving subscription order.
 * `allowEmpty` is for the client's *desired* room set (user channel remains
 * subscribed); wire-level subscribe requests keep the 1..200 rule.
 */
export function normalizeRoomIds(
  roomIds: readonly string[],
  options: { allowEmpty?: boolean } = {},
): string[] {
  if (!Array.isArray(roomIds)) {
    throw new TypeError("Realtime rooms must be an array");
  }
  if (roomIds.length > MAX_SUBSCRIBED_ROOMS) {
    throw new RangeError(
      `Realtime subscriptions support at most ${MAX_SUBSCRIBED_ROOMS} rooms`,
    );
  }
  const seen = new Set<string>();
  const distinct: string[] = [];
  for (const roomId of roomIds) {
    if (!isValidChannelId(roomId)) {
      throw new TypeError("Invalid realtime room id");
    }
    if (seen.has(roomId)) continue;
    seen.add(roomId);
    distinct.push(roomId);
  }
  if (distinct.length === 0 && options.allowEmpty !== true) {
    throw new RangeError("Realtime subscriptions require at least one room");
  }
  return distinct;
}

/** Wire room subscription list (`room:<id>`) for a SubscribeRequest. */
export function roomChannels(roomIds: readonly string[]): string[] {
  return normalizeRoomIds(roomIds).map(roomChannel);
}

/** Validate + dedupe project ids (0..50) preserving request order. */
export function normalizeProjectIds(projectIds: readonly string[]): string[] {
  if (!Array.isArray(projectIds)) {
    throw new TypeError("Realtime projects must be an array");
  }
  if (projectIds.length > MAX_SUBSCRIBED_PROJECTS) {
    throw new RangeError(
      `Realtime subscriptions support at most ${MAX_SUBSCRIBED_PROJECTS} projects`,
    );
  }
  const seen = new Set<string>();
  const distinct: string[] = [];
  for (const projectId of projectIds) {
    if (!isValidChannelId(projectId)) {
      throw new TypeError("Invalid realtime project id");
    }
    if (seen.has(projectId)) continue;
    seen.add(projectId);
    distinct.push(projectId);
  }
  return distinct;
}

export function projectChannels(projectIds: readonly string[]): string[] {
  return normalizeProjectIds(projectIds).map(projectChannel);
}

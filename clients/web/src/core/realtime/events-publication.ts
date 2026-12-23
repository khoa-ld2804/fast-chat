/* Realtime event channel/ordering derivation and publication validation.
 * Owned by core/realtime; pure TS with no DOM/Qwik access. */

import {
  parseChannel,
  projectChannel,
  roomChannel,
  userChannel,
} from "./channels.ts";
import {
  type RealtimeEvent,
  type RealtimePublication,
} from "./events-types.ts";
import { isRealtimeEvent, isRecord } from "./events-validation.ts";

/* ---------------- derivation ---------------- */

const USER_EVENT_KINDS: ReadonlySet<string> = new Set<RealtimeEvent["kind"]>([
  "workspace.updated",
  "channel.updated",
  "preferences.updated",
  "read_state.updated",
  "session.revoked",
  "membership.changed",
  "notification.summary",
  "project.access",
]);

const EPHEMERAL_ROOM_KINDS: ReadonlySet<string> = new Set<
  RealtimeEvent["kind"]
>(["typing.updated", "presence.updated"]);

export function isUserScopedEvent(event: RealtimeEvent): boolean {
  return USER_EVENT_KINDS.has(event.kind);
}

/** Channel an event must travel on (`room:<id>`, `project:<id>` or `user:<id>`). */
export function eventChannel(event: RealtimeEvent): string {
  if (USER_EVENT_KINDS.has(event.kind)) {
    return userChannel((event as { userId: string }).userId);
  }
  if (event.kind === "project.event") {
    return projectChannel(event.projectId);
  }
  return roomChannel((event as { roomId: string }).roomId);
}

/** Durable ordering value, or undefined for ephemeral/user events. */
export function eventSeq(event: RealtimeEvent): number | undefined {
  if (event.kind === "project.event") return event.seq;
  if (
    USER_EVENT_KINDS.has(event.kind) ||
    EPHEMERAL_ROOM_KINDS.has(event.kind)
  ) {
    return undefined;
  }
  return (event as { roomSeq: number }).roomSeq;
}

/** Monotonic document revision, or undefined for non-document events. */
export function eventRevision(event: RealtimeEvent): number | undefined {
  return event.kind === "document.updated"
    ? event.document.revision
    : undefined;
}

/** Build the canonical envelope for an event (throws on malformed input). */
export function createPublication(event: RealtimeEvent): RealtimePublication {
  if (!isRealtimeEvent(event)) {
    throw new TypeError("Cannot publish malformed realtime event");
  }
  const publication: RealtimePublication = {
    channel: eventChannel(event),
    data: event,
  };
  const seq = eventSeq(event);
  if (seq !== undefined) publication.seq = seq;
  const revision = eventRevision(event);
  if (revision !== undefined) publication.revision = revision;
  return publication;
}

/**
 * Wire-frame guard: validates payload shape, channel mapping, and that
 * `seq`/`revision` are present exactly when the event kind defines them and
 * match the payload (roomSeq / document.revision).
 */
export function isValidPublication(
  value: unknown,
): value is RealtimePublication {
  if (!isRecord(value)) return false;
  if (!isRealtimeEvent(value.data)) return false;
  if (!parseChannel(value.channel)) return false;
  if (eventChannel(value.data) !== value.channel) return false;
  const expectedSeq = eventSeq(value.data);
  const expectedRevision = eventRevision(value.data);
  if (expectedSeq === undefined) {
    if (value.seq !== undefined) return false;
  } else if (value.seq !== expectedSeq) {
    return false;
  }
  if (expectedRevision === undefined) {
    if (value.revision !== undefined) return false;
  } else if (value.revision !== expectedRevision) {
    return false;
  }
  return true;
}

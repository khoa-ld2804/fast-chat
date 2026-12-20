/* Ordering/catch-up helpers for realtime publications. Durable room events are
 * applied in contiguous roomSeq order; document snapshots also carry a
 * monotonic revision. Ephemeral typing/presence frames are never replayed. */
import {
  isValidPublication,
  type RealtimePublication,
} from "./events.ts";

export {
  MAX_CHANNEL_ID_LENGTH,
  MAX_SUBSCRIBED_PROJECTS,
  MAX_SUBSCRIBED_ROOMS,
  PROJECT_CHANNEL_PREFIX,
  ROOM_CHANNEL_PREFIX,
  USER_CHANNEL_PREFIX,
  isValidChannelId,
  normalizeProjectIds,
  normalizeRoomIds,
  parseChannel,
  projectChannel,
  projectChannels,
  roomChannel,
  roomChannels,
  userChannel,
  type ChannelScope,
  type ParsedChannel,
} from "./channels.ts";
export {
  REALTIME_EVENT_KINDS,
  createPublication,
  eventChannel,
  eventRevision,
  eventSeq,
  fromProtoPresenceEvent,
  fromProtoReadState,
  fromProtoRoomEvent,
  fromProtoTypingEvent,
  fromProtoUserEvent,
  isRealtimeEvent,
  isUserScopedEvent,
  isValidPublication,
  type ForumVoteUpdate,
  type RealtimeEvent,
  type RealtimeEventKind,
  type RealtimePublication,
} from "./events.ts";

export const DEFAULT_TYPING_TTL_MS = 5000;
export const DEFAULT_MAX_LOG = 200;
export const PROTOCOL_VERSION = 1;

export interface RealtimeCursor {
  seq?: number;
  revision?: number;
}

export function isDurablePublication(publication: RealtimePublication): boolean {
  return publication.seq !== undefined || publication.revision !== undefined;
}

/** Whether a publication is newer than the supplied channel cursor. */
export function isNewerPublication(
  publication: RealtimePublication,
  cursor?: RealtimeCursor,
): boolean {
  if (!cursor) return true;
  if (publication.seq !== undefined && cursor.seq !== undefined) {
    return publication.seq > cursor.seq;
  }
  if (publication.revision !== undefined && cursor.revision !== undefined) {
    return publication.revision > cursor.revision;
  }
  if (
    publication.seq === undefined &&
    publication.revision === undefined
  ) {
    return false;
  }
  return true;
}

export function advanceCursor(
  cursor: RealtimeCursor | undefined,
  publication: RealtimePublication,
): RealtimeCursor {
  const next: RealtimeCursor = cursor ? { ...cursor } : {};
  if (publication.seq !== undefined) {
    next.seq = Math.max(next.seq ?? 0, publication.seq);
  }
  if (publication.revision !== undefined) {
    next.revision = Math.max(next.revision ?? 0, publication.revision);
  }
  return next;
}

/**
 * Order a recovery batch: durable roomSeq ascending (primary), revision
 * ascending for revision-only snapshots, original order otherwise.
 */
export function sortPublicationsForRecovery(
  publications: readonly RealtimePublication[],
): RealtimePublication[] {
  return publications
    .map((publication, index) => ({ publication, index }))
    .sort((a, b) => {
      const aSeq = a.publication.seq;
      const bSeq = b.publication.seq;
      if (aSeq !== undefined && bSeq !== undefined && aSeq !== bSeq) return aSeq - bSeq;
      const aRev = a.publication.revision;
      const bRev = b.publication.revision;
      if (aRev !== undefined && bRev !== undefined && aRev !== bRev) return aRev - bRev;
      const aDurable = aSeq !== undefined || aRev !== undefined;
      const bDurable = bSeq !== undefined || bRev !== undefined;
      if (aDurable !== bDurable) return aDurable ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.publication);
}

/**
 * Filter a channel history for catch-up: valid envelopes on the channel,
 * durable, and strictly newer than the cursor, sorted oldest-first.
 */
export function selectRecoverablePublications(
  publications: readonly RealtimePublication[],
  channel: string,
  cursor?: RealtimeCursor,
): RealtimePublication[] {
  const eligible = publications.filter(
    (publication) =>
      isValidPublication(publication) &&
      publication.channel === channel &&
      isDurablePublication(publication) &&
      isNewerPublication(publication, cursor),
  );
  return sortPublicationsForRecovery(eligible);
}

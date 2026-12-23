/* Public entry point for typed realtime payloads, envelope validation, and
 * proto event adapters. Re-exports cohesive event modules under the existing
 * core/realtime/events module path. */

export { REALTIME_EVENT_KINDS } from "./events-types.ts";
export type {
  ForumVoteUpdate,
  RealtimeEvent,
  RealtimeEventKind,
  RealtimePublication,
} from "./events-types.ts";

export { isRealtimeEvent } from "./events-validation.ts";

export {
  createPublication,
  eventChannel,
  eventRevision,
  eventSeq,
  isUserScopedEvent,
  isValidPublication,
} from "./events-publication.ts";

export {
  fromProtoPresenceEvent,
  fromProtoReadState,
  fromProtoRoomEvent,
  fromProtoTypingEvent,
  fromProtoUserEvent,
} from "./events-adapters.ts";

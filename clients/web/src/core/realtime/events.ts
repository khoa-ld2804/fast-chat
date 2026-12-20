/* Typed realtime payloads + publication envelope. Mirrors proto/chat/v1/events.proto
 * semantics (camelCase fields, durable per-room events carry contiguous roomSeq;
 * typing/presence are ephemeral; user-channel events are own-device state).
 * Pure TS: no DOM/Qwik. Swapping the mock transport for Centrifugo binary
 * Protobuf only changes the frame codec, not this union or its ordering rules. */
import type {
  Document,
  ForumComment,
  ForumPost,
  ForumTargetType,
  ForumVoteValue,
  Message,
  PresenceEvent as ProtoPresenceEvent,
  ProjectEvent,
  ReadState,
  Room,
  RoomEvent as ProtoRoomEvent,
  TypingEvent as ProtoTypingEvent,
  UserEvent as ProtoUserEvent,
  UserPreferences,
  Workspace,
  WorkspaceChannel,
} from "../api/types.ts";
import { parseChannel, projectChannel, roomChannel, userChannel } from "./channels.ts";

/* ---------------- payload shapes ---------------- */

/** Absolute vote state after a mutation (proto ForumVoteUpdated). */
export interface ForumVoteUpdate {
  targetType: ForumTargetType;
  targetId: string;
  /** Owning post; set for comment targets, empty for post targets. */
  postId: string;
  actorId: string;
  /** Actor's resulting vote; "none" means cleared. */
  value: ForumVoteValue;
  score: number;
  upvotes: number;
  downvotes: number;
}

export type RealtimeEvent =
  /* room channel — durable (roomSeq, contiguous) */
  | {
      kind: "message.created";
      roomId: string;
      roomSeq: number;
      atMs: number;
      message: Message;
    }
  | {
      kind: "message.edited";
      roomId: string;
      roomSeq: number;
      atMs: number;
      message: Message;
    }
  | {
      kind: "message.deleted";
      roomId: string;
      roomSeq: number;
      atMs: number;
      messageId: string;
      deletedBy?: string;
      deletedAtMs: number;
      message?: Message;
    }
  | {
      kind: "message.reaction";
      roomId: string;
      roomSeq: number;
      atMs: number;
      messageId: string;
      userId: string;
      emoji: string;
      action: "add" | "remove";
      message?: Message;
    }
  | {
      kind: "message.pinned";
      roomId: string;
      roomSeq: number;
      atMs: number;
      messageId: string;
      pinned: boolean;
      actorId: string;
      message?: Message;
    }
  | {
      kind: "forum.post";
      action: "created" | "updated" | "deleted";
      roomId: string;
      roomSeq: number;
      atMs: number;
      post: ForumPost;
    }
  | {
      kind: "forum.comment";
      action: "created" | "updated" | "deleted";
      roomId: string;
      roomSeq: number;
      atMs: number;
      comment: ForumComment;
    }
  | {
      kind: "forum.vote";
      roomId: string;
      roomSeq: number;
      atMs: number;
      vote: ForumVoteUpdate;
    }
  | {
      kind: "document.updated";
      roomId: string;
      roomSeq: number;
      atMs: number;
      /** Full snapshot; revision is monotonic and carried on the envelope too. */
      document: Document;
    }
  | {
      kind: "room.updated";
      roomId: string;
      roomSeq: number;
      atMs: number;
      room: Room;
    }
  /* project channel — durable per-project activity seq (docs/13 §7.1) */
  | {
      kind: "project.event";
      projectId: string;
      seq: number;
      atMs: number;
      event: ProjectEvent;
    }
  /* room channel — ephemeral, never stored/replayed, no seq */
  | {
      kind: "typing.updated";
      roomId: string;
      userId: string;
      typing: boolean;
      sentAtMs: number;
    }
  | {
      kind: "presence.updated";
      roomId: string;
      userIds: string[];
      updatedAtMs: number;
    }
  /* user channel — own-device state */
  | {
      kind: "workspace.updated";
      userId: string;
      workspaceId: string;
      atMs: number;
      workspace?: Workspace;
      deleted?: boolean;
    }
  | {
      kind: "channel.updated";
      userId: string;
      workspaceId: string;
      channelId: string;
      atMs: number;
      channel?: WorkspaceChannel;
      deleted?: boolean;
    }
  | {
      kind: "preferences.updated";
      userId: string;
      version: number;
      atMs: number;
      preferences: UserPreferences;
    }
  | {
      kind: "read_state.updated";
      userId: string;
      roomId: string;
      lastReadSeq: number;
      updatedAt: string;
      atMs: number;
    }
  | {
      kind: "session.revoked";
      userId: string;
      sessionId: string;
      reason: string;
      atMs: number;
    }
  | {
      kind: "membership.changed";
      userId: string;
      roomId: string;
      change: "joined" | "left" | "removed";
      memberId?: string;
      atMs: number;
    }
  | {
      kind: "notification.summary";
      userId: string;
      atMs: number;
      unreadCount: number;
      latestNotification?: unknown;
    }
  | {
      kind: "project.access";
      userId: string;
      atMs: number;
      projectId: string;
      workspaceId: string;
      access: "granted" | "revoked";
      reason: "visibility" | "membership" | "project_deleted";
    };

export type RealtimeEventKind = RealtimeEvent["kind"];

export const REALTIME_EVENT_KINDS: readonly RealtimeEventKind[] = [
  "message.created",
  "message.edited",
  "message.deleted",
  "message.reaction",
  "message.pinned",
  "forum.post",
  "forum.comment",
  "forum.vote",
  "document.updated",
  "room.updated",
  "project.event",
  "typing.updated",
  "presence.updated",
  "workspace.updated",
  "channel.updated",
  "preferences.updated",
  "read_state.updated",
  "session.revoked",
  "membership.changed",
  "notification.summary",
  "project.access",
];

/** Publication envelope delivered per channel (Centrifugo publication). */
export interface RealtimePublication {
  channel: string;
  /** Durable room ordering (roomSeq) for room-scoped durable events. */
  seq?: number;
  /** Monotonic document revision for document.updated snapshots. */
  revision?: number;
  data: RealtimeEvent;
}

/* ---------------- runtime validation ---------------- */

type FieldCheck = (value: unknown) => boolean;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isString: FieldCheck = (value) => typeof value === "string";
const isNonEmptyString: FieldCheck = (value) => typeof value === "string" && value.length > 0;
const isOptionalString: FieldCheck = (value) => value === undefined || typeof value === "string";
const isFiniteNumber: FieldCheck = (value) => typeof value === "number" && Number.isFinite(value);
const isBoolean: FieldCheck = (value) => typeof value === "boolean";
const isOptionalBoolean: FieldCheck = (value) => value === undefined || typeof value === "boolean";
const isPositiveInt: FieldCheck = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const isNonNegativeInt: FieldCheck = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isRecordValue: FieldCheck = isRecord;
const isOptionalRecord: FieldCheck = (value) => value === undefined || isRecord(value);
const isStringArray: FieldCheck = (value) =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");
const oneOf =
  (...allowed: readonly string[]): FieldCheck =>
  (value) =>
    typeof value === "string" && allowed.includes(value);

const isMessageLike: FieldCheck = (value) =>
  isRecord(value) && isString(value.id) && isString(value.roomId);
const isDocumentSnapshot: FieldCheck = (value) =>
  isRecord(value) &&
  isString(value.roomId) &&
  isPositiveInt(value.revision) &&
  typeof value.bodyMarkdown === "string";
const isVoteUpdate: FieldCheck = (value) =>
  isRecord(value) &&
  oneOf("post", "comment")(value.targetType) &&
  isString(value.targetId) &&
  isString(value.postId) &&
  isString(value.actorId) &&
  oneOf("up", "down", "none")(value.value) &&
  isFiniteNumber(value.score) &&
  isFiniteNumber(value.upvotes) &&
  isFiniteNumber(value.downvotes);

const EVENT_SHAPES: Record<RealtimeEventKind, Record<string, FieldCheck>> = {
  "message.created": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    message: isMessageLike,
  },
  "message.edited": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    message: isMessageLike,
  },
  "message.deleted": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    messageId: isNonEmptyString,
    deletedBy: isOptionalString,
    deletedAtMs: isFiniteNumber,
    message: (value) => value === undefined || isMessageLike(value),
  },
  "message.reaction": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    messageId: isNonEmptyString,
    userId: isNonEmptyString,
    emoji: isNonEmptyString,
    action: oneOf("add", "remove"),
    message: (value) => value === undefined || isMessageLike(value),
  },
  "message.pinned": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    messageId: isNonEmptyString,
    pinned: isBoolean,
    actorId: isNonEmptyString,
    message: (value) => value === undefined || isMessageLike(value),
  },
  "forum.post": {
    action: oneOf("created", "updated", "deleted"),
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    post: isRecordValue,
  },
  "forum.comment": {
    action: oneOf("created", "updated", "deleted"),
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    comment: isRecordValue,
  },
  "forum.vote": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    vote: isVoteUpdate,
  },
  "document.updated": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    document: isDocumentSnapshot,
  },
  "room.updated": {
    roomId: isNonEmptyString,
    roomSeq: isPositiveInt,
    atMs: isFiniteNumber,
    room: isRecordValue,
  },
  "project.event": {
    projectId: isNonEmptyString,
    seq: isPositiveInt,
    atMs: isFiniteNumber,
    event: isRecordValue,
  },
  "typing.updated": {
    roomId: isNonEmptyString,
    userId: isNonEmptyString,
    typing: isBoolean,
    sentAtMs: isFiniteNumber,
  },
  "presence.updated": {
    roomId: isNonEmptyString,
    userIds: isStringArray,
    updatedAtMs: isFiniteNumber,
  },
  "workspace.updated": {
    userId: isNonEmptyString,
    workspaceId: isNonEmptyString,
    atMs: isFiniteNumber,
    workspace: isOptionalRecord,
    deleted: isOptionalBoolean,
  },
  "channel.updated": {
    userId: isNonEmptyString,
    workspaceId: isNonEmptyString,
    channelId: isNonEmptyString,
    atMs: isFiniteNumber,
    channel: isOptionalRecord,
    deleted: isOptionalBoolean,
  },
  "preferences.updated": {
    userId: isNonEmptyString,
    version: isPositiveInt,
    atMs: isFiniteNumber,
    preferences: isRecordValue,
  },
  "read_state.updated": {
    userId: isNonEmptyString,
    roomId: isNonEmptyString,
    lastReadSeq: isNonNegativeInt,
    updatedAt: isString,
    atMs: isFiniteNumber,
  },
  "session.revoked": {
    userId: isNonEmptyString,
    sessionId: isNonEmptyString,
    reason: isString,
    atMs: isFiniteNumber,
  },
  "membership.changed": {
    userId: isNonEmptyString,
    roomId: isNonEmptyString,
    change: oneOf("joined", "left", "removed"),
    memberId: isOptionalString,
    atMs: isFiniteNumber,
  },
  "notification.summary": {
    userId: isNonEmptyString,
    atMs: isFiniteNumber,
    unreadCount: isNonNegativeInt,
  },
  "project.access": {
    userId: isNonEmptyString,
    atMs: isFiniteNumber,
    projectId: isNonEmptyString,
    workspaceId: isString,
    access: oneOf("granted", "revoked"),
    reason: oneOf("visibility", "membership", "project_deleted"),
  },
};

const EVENT_EXTRA: Partial<Record<RealtimeEventKind, (value: Record<string, unknown>) => boolean>> = {
  "workspace.updated": (value) => value.deleted === true || isRecord(value.workspace),
  "channel.updated": (value) => value.deleted === true || isRecord(value.channel),
};

export function isRealtimeEvent(value: unknown): value is RealtimeEvent {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  if (!(REALTIME_EVENT_KINDS as readonly string[]).includes(value.kind)) return false;
  const kind = value.kind as RealtimeEventKind;
  const shape = EVENT_SHAPES[kind];
  for (const key of Object.keys(shape)) {
    if (!shape[key]!(value[key])) return false;
  }
  const extra = EVENT_EXTRA[kind];
  return extra ? extra(value) : true;
}

/* ---------------- derivation ---------------- */

const USER_EVENT_KINDS: ReadonlySet<string> = new Set<RealtimeEventKind>([
  "workspace.updated",
  "channel.updated",
  "preferences.updated",
  "read_state.updated",
  "session.revoked",
  "membership.changed",
  "notification.summary",
  "project.access",
]);

const EPHEMERAL_ROOM_KINDS: ReadonlySet<string> = new Set<RealtimeEventKind>([
  "typing.updated",
  "presence.updated",
]);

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
  if (USER_EVENT_KINDS.has(event.kind) || EPHEMERAL_ROOM_KINDS.has(event.kind)) {
    return undefined;
  }
  return (event as { roomSeq: number }).roomSeq;
}

/** Monotonic document revision, or undefined for non-document events. */
export function eventRevision(event: RealtimeEvent): number | undefined {
  return event.kind === "document.updated" ? event.document.revision : undefined;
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
export function isValidPublication(value: unknown): value is RealtimePublication {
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

/* ---------------- proto event adapters (best-effort bridge for legacy bus) ---------------- */

/**
 * Map a proto-shaped `RoomEvent` from core/api/types onto the typed union.
 * Legacy mock events do not distinguish reaction/pin edits or carry
 * actor/value on votes; those degrade to message.edited / empty actor.
 */
export function fromProtoRoomEvent(event: ProtoRoomEvent): RealtimeEvent | null {
  const base = { roomId: event.roomId, roomSeq: event.roomSeq, atMs: event.createdAtMs };
  switch (event.type) {
    case "message_created":
      return event.message ? { kind: "message.created", ...base, message: event.message } : null;
    case "message_updated":
      return event.message ? { kind: "message.edited", ...base, message: event.message } : null;
    case "message_deleted": {
      const messageId = event.messageId ?? event.message?.id;
      if (!messageId) return null;
      return {
        kind: "message.deleted",
        ...base,
        messageId,
        deletedBy: event.message?.senderId,
        deletedAtMs: event.createdAtMs,
        ...(event.message ? { message: event.message } : {}),
      };
    }
    case "room_updated":
      return event.room ? { kind: "room.updated", ...base, room: event.room } : null;
    case "forum_post_created":
    case "forum_post_updated":
    case "forum_post_deleted": {
      if (!event.post) return null;
      const action = event.type === "forum_post_created"
        ? "created"
        : event.type === "forum_post_updated"
          ? "updated"
          : "deleted";
      return { kind: "forum.post", action, ...base, post: event.post };
    }
    case "forum_comment_created":
    case "forum_comment_updated":
    case "forum_comment_deleted": {
      if (!event.comment) return null;
      const action = event.type === "forum_comment_created"
        ? "created"
        : event.type === "forum_comment_updated"
          ? "updated"
          : "deleted";
      return { kind: "forum.comment", action, ...base, comment: event.comment };
    }
    case "forum_vote_updated": {
      const vote = event.vote;
      if (!vote) return null;
      return {
        kind: "forum.vote",
        ...base,
        vote: {
          targetType: vote.targetType,
          targetId: vote.targetId,
          postId: vote.targetType === "comment" ? (event.postId ?? "") : "",
          actorId: "",
          value: vote.myVote,
          score: vote.score,
          upvotes: vote.upvotes,
          downvotes: vote.downvotes,
        },
      };
    }
    case "document_updated":
      return event.document
        ? { kind: "document.updated", ...base, document: event.document }
        : null;
    default:
      return null;
  }
}

export function fromProtoTypingEvent(event: ProtoTypingEvent): RealtimeEvent {
  return {
    kind: "typing.updated",
    roomId: event.roomId,
    userId: event.userId,
    typing: event.typing,
    sentAtMs: event.sentAtMs,
  };
}

export function fromProtoPresenceEvent(event: ProtoPresenceEvent): RealtimeEvent {
  return {
    kind: "presence.updated",
    roomId: event.roomId,
    userIds: [...event.userIds],
    updatedAtMs: event.updatedAtMs,
  };
}

export function fromProtoReadState(readState: ReadState, atMs: number): RealtimeEvent {
  return {
    kind: "read_state.updated",
    userId: readState.userId,
    roomId: readState.roomId,
    lastReadSeq: readState.lastReadSeq,
    updatedAt: readState.updatedAt,
    atMs,
  };
}

/** Map a legacy own-device UserEvent; returns null for unknown/unpaid shapes. */
export function fromProtoUserEvent(userId: string, event: ProtoUserEvent): RealtimeEvent | null {
  switch (event.type) {
    case "read_state_updated": {
      if (!event.readState) return null;
      return fromProtoReadState(event.readState, event.sentAtMs);
    }
    case "session_revoked": {
      if (!event.sessionRevoked) return null;
      return {
        kind: "session.revoked",
        userId,
        sessionId: event.sessionRevoked.sessionId,
        reason: event.sessionRevoked.reason,
        atMs: event.sentAtMs,
      };
    }
    case "membership_changed": {
      if (!event.membershipChanged) return null;
      return {
        kind: "membership.changed",
        userId,
        roomId: event.membershipChanged.roomId,
        change: event.membershipChanged.roomEvent,
        ...(event.membershipChanged.userId !== undefined
          ? { memberId: event.membershipChanged.userId }
          : {}),
        atMs: event.sentAtMs,
      };
    }
    case "notification_summary": {
      if (!event.notificationSummary) return null;
      return {
        kind: "notification.summary",
        userId,
        atMs: event.sentAtMs,
        unreadCount: event.notificationSummary.unreadCount,
        ...(event.notificationSummary.latestNotification
          ? { latestNotification: event.notificationSummary.latestNotification }
          : {}),
      };
    }
    case "project_access_changed": {
      if (!event.projectAccessChanged) return null;
      return {
        kind: "project.access",
        userId,
        atMs: event.sentAtMs,
        projectId: event.projectAccessChanged.projectId,
        workspaceId: event.projectAccessChanged.workspaceId,
        access: event.projectAccessChanged.access,
        reason: event.projectAccessChanged.reason,
      };
    }
    default:
      return null;
  }
}

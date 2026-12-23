/* Runtime payload guards for typed realtime events.
 * Owned by core/realtime; pure TS with no DOM/Qwik access. */

import {
  REALTIME_EVENT_KINDS,
  type RealtimeEvent,
  type RealtimeEventKind,
} from "./events-types.ts";

/* ---------------- runtime validation ---------------- */

type FieldCheck = (value: unknown) => boolean;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isString: FieldCheck = (value) => typeof value === "string";
const isNonEmptyString: FieldCheck = (value) =>
  typeof value === "string" && value.length > 0;
const isOptionalString: FieldCheck = (value) =>
  value === undefined || typeof value === "string";
const isFiniteNumber: FieldCheck = (value) =>
  typeof value === "number" && Number.isFinite(value);
const isBoolean: FieldCheck = (value) => typeof value === "boolean";
const isOptionalBoolean: FieldCheck = (value) =>
  value === undefined || typeof value === "boolean";
const isPositiveInt: FieldCheck = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const isNonNegativeInt: FieldCheck = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isRecordValue: FieldCheck = isRecord;
const isOptionalRecord: FieldCheck = (value) =>
  value === undefined || isRecord(value);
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

const EVENT_EXTRA: Partial<
  Record<RealtimeEventKind, (value: Record<string, unknown>) => boolean>
> = {
  "workspace.updated": (value) =>
    value.deleted === true || isRecord(value.workspace),
  "channel.updated": (value) =>
    value.deleted === true || isRecord(value.channel),
};

export function isRealtimeEvent(value: unknown): value is RealtimeEvent {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  if (!(REALTIME_EVENT_KINDS as readonly string[]).includes(value.kind))
    return false;
  const kind = value.kind as RealtimeEventKind;
  const shape = EVENT_SHAPES[kind];
  for (const key of Object.keys(shape)) {
    if (!shape[key]!(value[key])) return false;
  }
  const extra = EVENT_EXTRA[kind];
  return extra ? extra(value) : true;
}

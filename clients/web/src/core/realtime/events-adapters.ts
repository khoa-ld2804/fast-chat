/* Best-effort adapters from legacy proto-shaped events onto the typed realtime
 * union. Owned by core/realtime; pure TS with no DOM/Qwik access. */

import type {
  PresenceEvent as ProtoPresenceEvent,
  ReadState,
  RoomEvent as ProtoRoomEvent,
  TypingEvent as ProtoTypingEvent,
  UserEvent as ProtoUserEvent,
} from "../api/types.ts";
import type { RealtimeEvent } from "./events-types.ts";

/* ---------------- proto event adapters (best-effort bridge for legacy bus) ---------------- */

/**
 * Map a proto-shaped `RoomEvent` from core/api/types onto the typed union.
 * Legacy mock events do not distinguish reaction/pin edits or carry
 * actor/value on votes; those degrade to message.edited / empty actor.
 */
export function fromProtoRoomEvent(
  event: ProtoRoomEvent,
): RealtimeEvent | null {
  const base = {
    roomId: event.roomId,
    roomSeq: event.roomSeq,
    atMs: event.createdAtMs,
  };
  switch (event.type) {
    case "message_created":
      return event.message
        ? { kind: "message.created", ...base, message: event.message }
        : null;
    case "message_updated":
      return event.message
        ? { kind: "message.edited", ...base, message: event.message }
        : null;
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
      return event.room
        ? { kind: "room.updated", ...base, room: event.room }
        : null;
    case "forum_post_created":
    case "forum_post_updated":
    case "forum_post_deleted": {
      if (!event.post) return null;
      const action =
        event.type === "forum_post_created"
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
      const action =
        event.type === "forum_comment_created"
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

export function fromProtoPresenceEvent(
  event: ProtoPresenceEvent,
): RealtimeEvent {
  return {
    kind: "presence.updated",
    roomId: event.roomId,
    userIds: [...event.userIds],
    updatedAtMs: event.updatedAtMs,
  };
}

export function fromProtoReadState(
  readState: ReadState,
  atMs: number,
): RealtimeEvent {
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
export function fromProtoUserEvent(
  userId: string,
  event: ProtoUserEvent,
): RealtimeEvent | null {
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

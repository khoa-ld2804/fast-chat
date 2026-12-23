/* Typed realtime payload shapes and publication envelope.
 * Owned by core/realtime; pure TS with no DOM/Qwik access. Mirrors
 * proto/chat/v1/events.proto semantics (camelCase fields, durable per-room
 * events carry contiguous roomSeq; typing/presence are ephemeral; user-channel
 * events are own-device state). */

import type {
  Document,
  ForumComment,
  ForumPost,
  ForumTargetType,
  ForumVoteValue,
  Message,
  ProjectEvent,
  Room,
  UserPreferences,
  Workspace,
  WorkspaceChannel,
} from "../api/types.ts";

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

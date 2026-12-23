/* Realtime stream payloads: room/user/project events, typing, and presence. */

import type {
  NotificationSummary,
  ProjectAccessChanged,
  ProjectEvent,
} from "../../projects/types";
import type {
  EmptyResponse,
  EventType,
  ForumTargetType,
  UserEventType,
} from "./common";
import type { Document } from "./documents";
import type { ForumComment, ForumPost, ForumVoteResult } from "./forum";
import type { Message } from "./messages";
import type { ReadState, Room } from "./rooms";

export interface StreamReady {
  rooms: string[];
  readyAtMs: number;
}

export interface RoomEvent {
  version: number;
  type: EventType;
  roomId: string;
  roomSeq: number;
  createdAtMs: number;
  message?: Message;
  messageId?: string;
  room?: Room;
  post?: ForumPost;
  postId?: string;
  comment?: ForumComment;
  commentId?: string;
  document?: Document;
  vote?: ForumVoteResult & { targetType: ForumTargetType; targetId: string };
}

export interface TypingEvent {
  roomId: string;
  userId: string;
  typing: boolean;
  sentAtMs: number;
}

export interface SessionRevoked {
  sessionId: string;
  reason: string;
}

export interface RoomMembershipChanged {
  roomId: string;
  roomEvent: "joined" | "left" | "removed";
  userId?: string;
}

export interface UserEvent {
  version: number;
  type: UserEventType;
  sentAtMs: number;
  readState?: ReadState;
  sessionRevoked?: SessionRevoked;
  membershipChanged?: RoomMembershipChanged;
  notificationSummary?: NotificationSummary;
  projectAccessChanged?: ProjectAccessChanged;
}

export interface PresenceEvent {
  roomId: string;
  userIds: string[];
  updatedAtMs: number;
}

export type RealtimeEvent =
  | { kind: "ready"; ready: StreamReady }
  | { kind: "room"; event: RoomEvent }
  | { kind: "typing"; event: TypingEvent }
  | { kind: "user"; event: UserEvent }
  | { kind: "presence"; event: PresenceEvent }
  | { kind: "project"; event: ProjectEvent }
  | { kind: "heartbeat"; timestampMs: number };

export interface RealtimeSubscription {
  rooms: string[];
  onEvent: (event: RealtimeEvent) => void;
}

export interface SendTypingRequest {
  roomId: string;
  typing: boolean;
}

export type SendTypingResponse = EmptyResponse;

export interface GetPresenceRequest {
  roomId: string;
}

export interface GetPresenceResponse {
  roomId: string;
  userIds: string[];
  updatedAtMs: number;
}

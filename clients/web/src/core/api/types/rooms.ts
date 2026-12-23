/* Rooms and per-user read-state contracts. */

import type { EmptyResponse, MemberRole, RoomKind } from "./common";

export interface Room {
  id: string;
  kind: RoomKind;
  name: string;
  topic: string;
  ownerId: string;
  lastSeq: number;
  lastActivityAtMs: number;
  createdAt: string;
  /** Local mock convenience: member ids + per-user read state. */
  memberIds?: string[];
  unread?: number;
  mentions?: number;
  muted?: boolean;
}

export interface RoomMember {
  roomId: string;
  userId: string;
  role: MemberRole;
  joinedAt: string;
}

export interface ReadState {
  roomId: string;
  userId: string;
  lastReadSeq: number;
  updatedAt: string;
}

export interface CreateRoomRequest {
  kind: RoomKind;
  name: string;
  topic?: string;
  memberIds?: string[];
  clientRequestId?: string;
  /** Workspace scope (defaults to caller's active workspace when omitted). */
  workspaceId?: string;
}

export interface ListRoomsRequest {
  pageSize?: number;
  cursor?: string;
  /** Workspace filter (omitted = all caller rooms). */
  workspaceId?: string;
}

export interface ListRoomsResponse {
  rooms: Room[];
  readStates: ReadState[];
  nextCursor?: string;
}

export interface GetRoomRequest {
  roomId: string;
}

export interface JoinRoomRequest {
  roomId: string;
  clientRequestId?: string;
}

export interface LeaveRoomRequest {
  roomId: string;
  clientRequestId?: string;
}

export type LeaveRoomResponse = EmptyResponse;

export interface MarkReadRequest {
  roomId: string;
  upToSeq: number;
}

export interface GetReadStatesRequest {
  roomIds: string[];
}

export interface GetReadStatesResponse {
  readStates: ReadState[];
}

import { apiErrors } from "../../../core/api/index.ts";
import type {
  CreateRoomRequest,
  EmptyResponse,
  GetReadStatesRequest,
  ListRoomsRequest,
  ReadState,
  Room,
  RoomMember,
} from "../../../core/api/types.ts";
import { clone, idempotencyKey, iso, utf8 } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const roomMethods = {
  /* ---------------- RoomService ---------------- */

  async createRoom(req: CreateRoomRequest): Promise<Room> {
    await this.arrive();
    const userId = this.requireUserId();
    if (!req.kind || req.kind === "unspecified") {
      throw apiErrors.invalidArgument("Room kind is required", "kind");
    }
    const name = (req.name ?? "").trim();
    if (!name) throw apiErrors.invalidArgument("Room name is required", "name");
    if (utf8(name) > 80)
      throw apiErrors.invalidArgument("Room name is too long", "name");
    const requestId = idempotencyKey(req.clientRequestId, "clientRequestId");
    if (requestId) {
      const existingId = this.state.roomRequests[`${userId}:${requestId}`];
      if (existingId) {
        const existing = this.state.rooms.find(
          (room) => room.id === existingId,
        );
        if (existing) return clone(this.roomView(existing, userId));
      }
    }
    const roomId = this.nextId("room");
    const now = this.nowMs();
    const requestedMembers = [userId, ...(req.memberIds ?? [])];
    const memberIds: string[] = [];
    for (const id of requestedMembers) {
      if (this.state.users[id] && !memberIds.includes(id)) memberIds.push(id);
    }
    if (req.kind === "direct") {
      const other = memberIds.find((id) => id !== userId);
      if (!other)
        throw apiErrors.invalidArgument(
          "Direct rooms need another member",
          "memberIds",
        );
    }
    const room: Room = {
      id: roomId,
      kind: req.kind,
      name,
      topic: req.topic ?? "",
      ownerId: userId,
      lastSeq: 0,
      lastActivityAtMs: now,
      createdAt: iso(now),
      memberIds,
    };
    this.state.rooms.push(room);
    for (const memberId of memberIds) {
      this.state.members.push({
        roomId,
        userId: memberId,
        role: memberId === userId ? "owner" : "member",
        joinedAt: iso(now),
      });
      this.state.readStates[this.readStateKey(roomId, memberId)] = {
        roomId,
        userId: memberId,
        lastReadSeq: 0,
        updatedAt: iso(now),
      };
    }
    this.state.messages[roomId] = [];
    if (req.kind === "document") {
      this.state.documents[roomId] = {
        roomId,
        title: name,
        bodyMarkdown: "",
        revision: 1,
        updatedBy: userId,
        updatedAt: iso(now),
        createdAt: iso(now),
      };
    }
    if (requestId) this.state.roomRequests[`${userId}:${requestId}`] = roomId;
    for (const memberId of memberIds) {
      if (memberId === userId) continue;
      this.publishUser(memberId, {
        type: "membership_changed",
        membershipChanged: { roomId, roomEvent: "joined", userId },
      });
    }
    this.persist();
    return clone(this.roomView(room, userId));
  },

  roomView(room: Room, userId: string): Room {
    const memberIds = this.state.members
      .filter((member) => member.roomId === room.id)
      .map((member) => member.userId);
    const readState = this.state.readStates[this.readStateKey(room.id, userId)];
    const unread = Math.max(0, room.lastSeq - (readState?.lastReadSeq ?? 0));
    return {
      ...room,
      memberIds,
      unread,
    };
  },

  async listRooms(req: ListRoomsRequest = {}): Promise<{
    rooms: Room[];
    readStates: ReadState[];
    nextCursor?: string;
  }> {
    await this.arrive();
    const userId = this.requireUserId();
    const visible = this.state.rooms.filter(
      (room) => !!this.membership(room.id, userId),
    );
    const pageSize = Math.min(200, Math.max(1, req.pageSize ?? 50));
    const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
    const page = visible.slice(offset, offset + pageSize);
    const nextCursor =
      offset + page.length < visible.length
        ? String(offset + page.length)
        : undefined;
    const readStates = page
      .map((room) => this.state.readStates[this.readStateKey(room.id, userId)])
      .filter((state): state is ReadState => !!state);
    return {
      rooms: clone(page.map((room) => this.roomView(room, userId))),
      readStates: clone(readStates),
      ...(nextCursor ? { nextCursor } : {}),
    };
  },

  async getRoom(req: { roomId: string }): Promise<Room> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    return clone(this.roomView(room, userId));
  },

  async joinRoom(req: {
    roomId: string;
    clientRequestId?: string;
  }): Promise<RoomMember> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomById(req.roomId);
    const existing = this.membership(room.id, userId);
    if (existing) return clone(existing);
    const member: RoomMember = {
      roomId: room.id,
      userId,
      role: "member",
      joinedAt: iso(this.nowMs()),
    };
    this.state.members.push(member);
    if (!room.memberIds) room.memberIds = [];
    if (!room.memberIds.includes(userId)) room.memberIds.push(userId);
    this.state.readStates[this.readStateKey(room.id, userId)] = {
      roomId: room.id,
      userId,
      lastReadSeq: 0,
      updatedAt: iso(this.nowMs()),
    };
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "room_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      room: clone(this.roomView(room, userId)),
    });
    this.publishUser(userId, {
      type: "membership_changed",
      membershipChanged: { roomId: room.id, roomEvent: "joined", userId },
    });
    this.persist();
    return clone(member);
  },

  async leaveRoom(req: {
    roomId: string;
    clientRequestId?: string;
  }): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomById(req.roomId);
    const member = this.membership(room.id, userId);
    if (!member) return {};
    this.state.members = this.state.members.filter(
      (entry) => !(entry.roomId === room.id && entry.userId === userId),
    );
    if (room.memberIds)
      room.memberIds = room.memberIds.filter((id) => id !== userId);
    if (room.ownerId === userId) {
      const nextOwner = this.state.members.find((m) => m.roomId === room.id);
      if (nextOwner) {
        nextOwner.role = "owner";
        room.ownerId = nextOwner.userId;
      }
    }
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "room_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      room: clone(room),
    });
    this.publishUser(userId, {
      type: "membership_changed",
      membershipChanged: { roomId: room.id, roomEvent: "left", userId },
    });
    this.persist();
    return {};
  },

  async markRead(req: { roomId: string; upToSeq: number }): Promise<ReadState> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    const current = this.state.readStates[
      this.readStateKey(room.id, userId)
    ] ?? {
      roomId: room.id,
      userId,
      lastReadSeq: 0,
      updatedAt: iso(this.nowMs()),
    };
    const requested = Number.isFinite(req.upToSeq)
      ? Math.max(0, Math.trunc(req.upToSeq))
      : 0;
    const lastReadSeq = Math.min(
      room.lastSeq,
      Math.max(current.lastReadSeq, requested),
    );
    const next: ReadState = {
      ...current,
      lastReadSeq,
      updatedAt: iso(this.nowMs()),
    };
    this.state.readStates[this.readStateKey(room.id, userId)] = next;
    this.publishUser(userId, {
      type: "read_state_updated",
      readState: clone(next),
    });
    this.persist();
    return clone(next);
  },

  async getReadStates(
    req: GetReadStatesRequest,
  ): Promise<{ readStates: ReadState[] }> {
    await this.arrive();
    const userId = this.requireUserId();
    const readStates: ReadState[] = [];
    for (const roomId of req.roomIds ?? []) {
      if (!this.membership(roomId, userId)) continue;
      const state = this.state.readStates[this.readStateKey(roomId, userId)];
      if (state) readStates.push(clone(state));
    }
    return { readStates };
  },
} satisfies ThisType<MockBackendInternal>;

/* Real Centrifugo WebSocket transport (binary Protobuf client protocol).
 * SSR-safe: imports centrifuge lazily inside the browser-only connect(). */
import { fromBinary } from "@bufbuild/protobuf";
import type { RealtimeEvent } from "~/core/realtime/events.ts";
import {
  EventType,
  RoomEventSchema,
  TypingEventSchema,
  UserEventSchema,
  UserEventType,
  type RoomEvent as ProtoRoomEvent,
  type TypingEvent as ProtoTypingEvent,
  type UserEvent as ProtoUserEvent,
} from "~/gen/chat/v1/events_pb";
import { ProjectEventSchema } from "~/gen/chat/v1/chat_pb";
import {
  mapDocument,
  mapForumComment,
  mapForumPost,
  mapMessage,
  mapProjectEvent,
  mapReadState,
  mapRoom,
} from "../api/remote.ts";
import { parseChannel } from "~/core/realtime/channels.ts";
import type { RealtimeConnectionStatus } from "~/core/realtime/client.ts";

export interface RealtimeGrant {
  wsUrl: string;
  token: string;
  channelTokens: Record<string, string>;
  expiresAtMs: number;
}

export interface RemoteRealtimeCallbacks {
  onEvent(event: RealtimeEvent): void;
  onStatus?(status: RealtimeConnectionStatus, info: { reconnect: boolean }): void;
  /** A room channel joined/left; presence should be re-read via GetPresence. */
  onPresenceInvalidated?(roomId: string): void;
  onSubscribed?(channel: string): void;
}

export interface RemoteRealtimeHandle {
  setRooms(roomIds: readonly string[]): void;
  setProjects(projectIds: readonly string[]): void;
  refreshTokens(): Promise<void>;
  disconnect(): void;
}

const TOKEN_SKEW_MS = 45_000;
const MAX_ROOMS = 200;

export function decodeRoomOrTyping(
  channel: string,
  bytes: Uint8Array,
): RealtimeEvent | null {
  const roomId = parseChannel(channel)?.id ?? "";
  // TypingEvent starts with field 1 (room_id, string -> tag 0x0a); RoomEvent
  // starts with version (uint32 -> 0x08) when set, otherwise room_id (field 2).
  const looksTyping = bytes.length > 0 && bytes[0] === 0x0a;
  if (looksTyping) {
    try {
      return typingEventToRealtime(fromBinary(TypingEventSchema, bytes));
    } catch {
      /* fall through to RoomEvent */
    }
  }
  const ev = fromBinary(RoomEventSchema, bytes);
  return roomEventToRealtime(ev, roomId);
}

export function typingEventToRealtime(ev: ProtoTypingEvent): RealtimeEvent {
  return {
    kind: "typing.updated",
    roomId: ev.roomId,
    userId: ev.userId,
    typing: ev.typing,
    sentAtMs: Number(ev.sentAtMs),
  };
}

export function roomEventToRealtime(
  ev: ProtoRoomEvent,
  channelRoomId?: string,
): RealtimeEvent | null {
  const roomId = ev.roomId || channelRoomId || "";
  if (!roomId) return null;
  const roomSeq = Number(ev.roomSeq);
  const atMs = Number(ev.committedAtMs);
  const base = { roomId, roomSeq, atMs };
  switch (ev.type) {
    case EventType.MESSAGE_CREATED: {
      if (ev.payload.case !== "message") return null;
      return { kind: "message.created", ...base, message: mapMessage(ev.payload.value) };
    }
    case EventType.MESSAGE_UPDATED: {
      if (ev.payload.case !== "message") return null;
      return { kind: "message.edited", ...base, message: mapMessage(ev.payload.value) };
    }
    case EventType.MESSAGE_DELETED: {
      const deleted = ev.payload.case === "deleted" ? ev.payload.value : undefined;
      const message = ev.payload.case === "message" ? mapMessage(ev.payload.value) : undefined;
      const messageId = deleted?.messageId || message?.id;
      if (!messageId) return null;
      return {
        kind: "message.deleted",
        ...base,
        messageId,
        deletedBy: deleted?.deletedBy || undefined,
        deletedAtMs: deleted ? Number(deleted.deletedAtMs) : atMs,
        ...(message ? { message } : {}),
      };
    }
    case EventType.ROOM_UPDATED: {
      if (ev.payload.case !== "room") return null;
      return { kind: "room.updated", ...base, room: mapRoom(ev.payload.value) };
    }
    case EventType.FORUM_POST_CREATED:
    case EventType.FORUM_POST_UPDATED:
    case EventType.FORUM_POST_DELETED: {
      if (ev.payload.case !== "forumPost") return null;
      const action =
        ev.type === EventType.FORUM_POST_CREATED
          ? "created"
          : ev.type === EventType.FORUM_POST_UPDATED
            ? "updated"
            : "deleted";
      return {
        kind: "forum.post",
        action,
        ...base,
        post: mapForumPost(ev.payload.value),
      };
    }
    case EventType.FORUM_COMMENT_CREATED:
    case EventType.FORUM_COMMENT_UPDATED:
    case EventType.FORUM_COMMENT_DELETED: {
      if (ev.payload.case !== "forumComment") return null;
      const action =
        ev.type === EventType.FORUM_COMMENT_CREATED
          ? "created"
          : ev.type === EventType.FORUM_COMMENT_UPDATED
            ? "updated"
            : "deleted";
      return {
        kind: "forum.comment",
        action,
        ...base,
        comment: mapForumComment(ev.payload.value),
      };
    }
    case EventType.FORUM_VOTE_UPDATED: {
      if (ev.payload.case !== "forumVoteUpdated") return null;
      const vote = ev.payload.value;
      const targetType = vote.targetType === 2 ? "comment" : "post";
      return {
        kind: "forum.vote",
        ...base,
        vote: {
          targetType,
          targetId: vote.targetId,
          postId: vote.postId,
          actorId: vote.actorId,
          value:
            vote.value === 1 ? "up" : vote.value === 2 ? "down" : "none",
          score: Number(vote.score),
          upvotes: vote.upvotes,
          downvotes: vote.downvotes,
        },
      };
    }
    case EventType.DOCUMENT_UPDATED: {
      if (ev.payload.case !== "document") return null;
      return {
        kind: "document.updated",
        ...base,
        document: mapDocument(ev.payload.value),
      };
    }
    default:
      return null;
  }
}

export function userEventToRealtime(
  ev: ProtoUserEvent,
  channelUserId: string,
): RealtimeEvent | null {
  switch (ev.type) {
    case UserEventType.READ_STATE_UPDATED: {
      if (ev.payload.case !== "readState") return null;
      const rs = mapReadState(ev.payload.value);
      return {
        kind: "read_state.updated",
        userId: channelUserId,
        roomId: rs.roomId,
        lastReadSeq: rs.lastReadSeq,
        updatedAt: rs.updatedAt,
        atMs: Number(ev.sentAtMs),
      };
    }
    case UserEventType.SESSION_REVOKED: {
      if (ev.payload.case !== "sessionRevoked") return null;
      return {
        kind: "session.revoked",
        userId: channelUserId,
        sessionId: ev.payload.value.sessionId,
        reason: ev.payload.value.reason,
        atMs: Number(ev.sentAtMs),
      };
    }
    case UserEventType.ROOM_MEMBERSHIP_CHANGED: {
      if (ev.payload.case !== "membershipChanged") return null;
      const change = ev.payload.value;
      const kind =
        change.roomEvent === "joined" || change.roomEvent === "left"
          ? change.roomEvent
          : "removed";
      return {
        kind: "membership.changed",
        userId: channelUserId,
        roomId: change.roomId,
        change: kind,
        atMs: Number(ev.sentAtMs),
      };
    }
    case UserEventType.NOTIFICATION_SUMMARY: {
      if (ev.payload.case !== "notificationSummary") return null;
      const summary = ev.payload.value;
      return {
        kind: "notification.summary",
        userId: channelUserId,
        atMs: Number(ev.sentAtMs),
        unreadCount: summary.unreadCount,
        ...(summary.latestNotification
          ? { latestNotification: summary.latestNotification }
          : {}),
      };
    }
    case UserEventType.PROJECT_ACCESS_CHANGED: {
      if (ev.payload.case !== "projectAccessChanged") return null;
      const change = ev.payload.value;
      return {
        kind: "project.access",
        userId: channelUserId,
        atMs: Number(ev.sentAtMs),
        projectId: change.projectId,
        workspaceId: change.workspaceId,
        access: change.access === 1 ? "granted" : "revoked",
        reason:
          change.reason === 1
            ? "visibility"
            : change.reason === 2
              ? "membership"
              : "project_deleted",
      };
    }
    default:
      return null;
  }
}

/** Decode any Centrifugo publication payload for a channel. */
export function decodePublication(
  channel: string,
  data: unknown,
): RealtimeEvent | null {
  let bytes: Uint8Array | null = null;
  if (data instanceof Uint8Array) bytes = data;
  else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else if (ArrayBuffer.isView(data)) {
    bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (!bytes || bytes.length === 0) return null;
  const parsed = parseChannel(channel);
  if (!parsed) return null;
  if (parsed.scope === "user") {
    const ev = fromBinary(UserEventSchema, bytes);
    return userEventToRealtime(ev, parsed.id);
  }
  if (parsed.scope === "project") {
    try {
      const ev = fromBinary(ProjectEventSchema, bytes);
      const projectId = ev.projectId || parsed.id;
      return {
        kind: "project.event",
        projectId,
        seq: Number(ev.seq),
        atMs: Number(ev.sentAtMs),
        event: mapProjectEvent(ev),
      };
    } catch {
      return null;
    }
  }
  return decodeRoomOrTyping(channel, bytes);
}

export interface CreateRemoteRealtimeOptions {
  /** When omitted, only room/project channels are subscribed (no user channel). */
  userId?: string;
  rooms: readonly string[];
  projects?: readonly string[];
  fetchGrant(roomIds: string[], projectIds: string[]): Promise<RealtimeGrant>;
  callbacks: RemoteRealtimeCallbacks;
}

/**
 * Centrifugo WebSocket client over the binary Protobuf protocol. Owns one
 * connection, `user:<userId>` + `room:<id>` channel subscriptions, token
 * refresh, reconnect lifecycle and publication decoding into RealtimeEvent.
 */
export function createRemoteRealtime(
  options: CreateRemoteRealtimeOptions,
): RemoteRealtimeHandle {
  const { userId, callbacks, fetchGrant } = options;
  let closed = false;
  let rooms = normalizeRooms(options.rooms);
  let projects = normalizeProjects(options.projects ?? []);
  let grant: RealtimeGrant | null = null;
  let grantPromise: Promise<RealtimeGrant> | null = null;
  let client: import("centrifuge/build/protobuf").Centrifuge | null = null;
  let everConnected = false;
  const subs = new Map<string, import("centrifuge/build/protobuf").Subscription>();

  const userChannel = userId ? `user:${userId}` : null;
  const roomChannel = (roomId: string) => `room:${roomId}`;
  const projectChannel = (projectId: string) => `project:${projectId}`;

  // WHY one grant bundle with a skew window: avoids a token round-trip for
  // every 100ms reconnect attempt, while refreshing before expiry so a network
  // hiccup does not leave the client with an already-expired Centrifugo token.
  // The in-flight promise single-flights concurrent subscription refreshes.
  const ensureGrant = async (
    neededRooms: string[],
    neededProjects: string[] = projects,
    force = false,
  ): Promise<RealtimeGrant> => {
    const needs = [
      ...(userChannel ? [userChannel] : []),
      ...neededRooms.map(roomChannel),
      ...neededProjects.map(projectChannel),
    ];
    const fresh =
      grant &&
      !force &&
      grant.expiresAtMs - Date.now() > TOKEN_SKEW_MS &&
      needs.every((ch) => ch in grant!.channelTokens);
    if (fresh && grant) return grant;
    if (grantPromise && !force) return grantPromise;
    const run = fetchGrant(neededRooms, neededProjects).then((next) => {
      if (!closed) grant = next;
      return next;
    });
    grantPromise = run;
    try {
      return await run;
    } finally {
      if (grantPromise === run) grantPromise = null;
    }
  };

  const emitStatus = (status: RealtimeConnectionStatus, reconnect: boolean) => {
    callbacks.onStatus?.(status, { reconnect });
  };

  const subscribeChannel = async (channel: string) => {
    if (closed || !client || subs.has(channel)) return;
    const parsed = parseChannel(channel);
    if (!parsed) return;
    const scope = parsed.scope;
    const channelRoomId = parsed.id;
    const neededRooms = scope === "room" ? [channelRoomId] : rooms;
    const neededProjects =
      scope === "project" ? [channelRoomId] : projects;
    let g: RealtimeGrant;
    try {
      g = await ensureGrant(neededRooms, neededProjects);
    } catch {
      emitStatus("offline", everConnected);
      return;
    }
    if (closed || !client || subs.has(channel)) return;
    if (!everConnected) emitStatus("connecting", false);
    const stale = client.getSubscription(channel);
    if (stale) client.removeSubscription(stale);
    const initialToken = g.channelTokens[channel];
    const sub = client.newSubscription(channel, {
      ...(initialToken ? { token: initialToken } : {}),
      getToken: async () => {
        const next = await ensureGrant(
          scope === "room" ? [channelRoomId] : rooms,
          neededProjects,
          true,
        );
        return next.channelTokens[channel] ?? "";
      },
    });
    sub.on("publication", (ctx) => {
      try {
        const event = decodePublication(channel, ctx.data);
        if (event) callbacks.onEvent(event);
      } catch {
        /* Ignore malformed/unknown frames without breaking delivery. */
      }
    });
    sub.on("subscribed", () => {
      callbacks.onSubscribed?.(channel);
      if (scope === "room") {
        callbacks.onPresenceInvalidated?.(channelRoomId);
      }
    });
    sub.on("join", (...args: unknown[]) => {
      void args;
      if (scope === "room") {
        callbacks.onPresenceInvalidated?.(channelRoomId);
      }
    });
    sub.on("leave", (...args: unknown[]) => {
      void args;
      if (scope === "room") {
        callbacks.onPresenceInvalidated?.(channelRoomId);
      }
    });
    sub.on("error", () => {
      /* SDK retries token refreshes/reconnects automatically. */
    });
    subs.set(channel, sub);
    sub.subscribe();
  };

  const syncSubscriptions = () => {
    const desired = new Set<string>([
      ...(userChannel ? [userChannel] : []),
      ...rooms.map(roomChannel),
      ...projects.map(projectChannel),
    ]);
    for (const [channel, sub] of [...subs.entries()]) {
      if (desired.has(channel)) continue;
      subs.delete(channel);
      sub.removeAllListeners();
      if (client) client.removeSubscription(sub);
      else sub.unsubscribe();
    }
    for (const channel of desired) {
      if (!subs.has(channel)) void subscribeChannel(channel);
    }
  };

  const start = async () => {
    const { Centrifuge } = await import("centrifuge/build/protobuf");
    if (closed) return;
    let g: RealtimeGrant;
    try {
      g = await ensureGrant(rooms, projects);
    } catch {
      emitStatus("offline", false);
      return;
    }
    if (closed) return;
    emitStatus("connecting", false);
    client = new Centrifuge(g.wsUrl, {
      token: g.token,
      getToken: async () => {
        const next = await ensureGrant(rooms, projects, true);
        return next.token;
      },
    });
    client.on("state", (ctx: { newState: string; oldState: string }) => {
      if (ctx.newState === ctx.oldState) return;
      if (ctx.newState === "connected") {
        const reconnect = everConnected;
        everConnected = true;
        emitStatus("connected", reconnect);
      } else if (ctx.newState === "connecting" || ctx.newState === "reconnecting") {
        emitStatus(everConnected ? "reconnecting" : "connecting", everConnected);
      } else if (ctx.newState === "disconnected") {
        emitStatus("offline", everConnected);
      }
    });
    client.on("error", () => {
      /* Reconnect loop is owned by centrifuge-js. */
    });
    client.connect();
    syncSubscriptions();
  };

  void start();

  return {
    setRooms(next) {
      const normalized = normalizeRooms(next);
      if (
        normalized.length === rooms.length &&
        normalized.every((id, i) => id === rooms[i])
      ) {
        return;
      }
      rooms = normalized;
      if (client) {
        void ensureGrant(rooms, projects).then(() => {
          if (!closed) syncSubscriptions();
        });
      }
    },
    setProjects(next) {
      const normalized = normalizeProjects(next);
      if (
        normalized.length === projects.length &&
        normalized.every((id, i) => id === projects[i])
      ) {
        return;
      }
      projects = normalized;
      if (client) {
        void ensureGrant(rooms, projects).then(() => {
          if (!closed) syncSubscriptions();
        });
      }
    },
    async refreshTokens() {
      if (closed) return;
      await ensureGrant(rooms, projects, true);
    },
    disconnect() {
      if (closed) return;
      closed = true;
      for (const sub of subs.values()) {
        sub.unsubscribe();
        sub.removeAllListeners();
      }
      subs.clear();
      client?.disconnect();
      client = null;
      emitStatus("closed", everConnected);
    },
  };
}

function normalizeRooms(roomIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of roomIds) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_ROOMS) break;
  }
  return out;
}

function normalizeProjects(projectIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of projectIds) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= 50) break;
  }
  return out;
}

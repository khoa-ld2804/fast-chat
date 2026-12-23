import { apiErrors } from "../../../core/api/index.ts";
import {
  createWorkspaceAccessState,
  normalizeWorkspaceDirectory,
} from "../../../core/workspace/index.ts";
import type {
  AppearancePreferences,
  AuthMethod,
  Room,
  RoomEvent,
  RoomMember,
  SessionGrant,
  SessionInfo,
  User,
  UserEvent,
} from "../../../core/api/types.ts";
import type { MockProjectsHost } from "../../projects/mock-backend.ts";
import type { WorkspaceState } from "../../../core/permissions/types.ts";
import type { MockState, StoredSession } from "./types.ts";
import { createSeedState } from "./seed-state.ts";
import { clone, defaultAppearance, isRecord, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const infraMethods = {
  /* ---- infra ---- */

  loadOrSeed(): MockState {
    if (this.storage) {
      try {
        const raw = this.storage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (
            isRecord(parsed) &&
            parsed.schema === 1 &&
            isRecord(parsed.users)
          ) {
            const state = parsed as unknown as MockState;
            const directory = normalizeWorkspaceDirectory({
              activeWorkspaceId: state.activeWorkspaceId,
              workspaces: state.workspaces,
              channels: state.channels,
            });
            state.activeWorkspaceId = directory.activeWorkspaceId;
            state.workspaces = directory.workspaces;
            state.channels = directory.channels;
            const rawAccess = isRecord(state.workspaceAccess)
              ? state.workspaceAccess
              : {};
            const access: Record<string, WorkspaceState> = {};
            for (const workspace of directory.workspaces) {
              const candidate = rawAccess[workspace.id];
              access[workspace.id] = isRecord(candidate)
                ? createWorkspaceAccessState(
                    workspace,
                    candidate as unknown as WorkspaceState,
                  )
                : createWorkspaceAccessState(workspace);
            }
            state.workspaceAccess = access;
            return state;
          }
        }
      } catch {
        /* corrupt storage falls back to fresh seed */
      }
    }
    const seeded = createSeedState(this.nowFn());
    if (this.storage) {
      try {
        this.storage.setItem(this.storageKey, JSON.stringify(seeded));
      } catch {
        /* ignore quota errors */
      }
    }
    return seeded;
  },

  persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      /* ignore quota errors */
    }
  },

  async arrive(): Promise<void> {
    if (this.latencyMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, this.latencyMs));
    }
  },

  nextId(prefix: string): string {
    this.state.seq += 1;
    return `${prefix}-${this.state.seq}`;
  },

  nowMs(): number {
    return this.nowFn();
  },

  sessionUserId(): string {
    const token = this.state.activeToken;
    if (!token) throw apiErrors.unauthenticated();
    const stored = this.state.sessions[token];
    if (!stored) throw apiErrors.unauthenticated("Session is invalid");
    if (
      stored.info.expiresAt <= iso(this.nowMs()) ||
      (stored.info as SessionInfo & { revokedAt?: string }).revokedAt
    ) {
      throw apiErrors.unauthenticated("Session expired");
    }
    return stored.userId;
  },

  requireUserId(): string {
    return this.sessionUserId();
  },

  requireUser(): User {
    const userId = this.requireUserId();
    const user = this.state.users[userId];
    if (!user) throw apiErrors.unauthenticated();
    return user;
  },

  sessionInfoFor(stored: StoredSession, currentToken: string): SessionInfo {
    return { ...stored.info, current: stored.token === currentToken };
  },

  createSession(
    user: User,
    method: AuthMethod,
    deviceId: string,
    deviceName: string | undefined,
    mfaVerified: boolean,
  ): SessionGrant {
    const now = this.nowMs();
    const token = `ct1_mock_${this.nextId("sess")}_${this.state.seq.toString(36)}`;
    const sessionId = this.nextId("session");
    const expiresAt = iso(now + 7 * 24 * 60 * 60 * 1000);
    const info: SessionInfo = {
      id: sessionId,
      deviceId,
      ...(deviceName ? { deviceName } : {}),
      authMethod: method,
      mfaVerified,
      createdAt: iso(now),
      lastUsedAt: iso(now),
      expiresAt,
      current: true,
    };
    this.state.sessions[token] = {
      token,
      userId: user.id,
      info,
    };
    this.state.activeToken = token;
    return {
      token,
      sessionId,
      expiresAt,
      user: clone(user),
      authMethod: method,
      mfaVerified,
      emailVerified: user.emailVerified ?? false,
    };
  },

  roomById(roomId: string): Room {
    const room = this.state.rooms.find((candidate) => candidate.id === roomId);
    if (!room) throw apiErrors.notFound("Room not found");
    return room;
  },

  roomForMember(roomId: string, userId: string): Room {
    const room = this.roomById(roomId);
    const member = this.state.members.find(
      (m) => m.roomId === roomId && m.userId === userId,
    );
    if (!member) throw apiErrors.notFound("Room not found");
    return room;
  },

  membership(roomId: string, userId: string): RoomMember | undefined {
    return this.state.members.find(
      (m) => m.roomId === roomId && m.userId === userId,
    );
  },

  canModerate(roomId: string, userId: string): boolean {
    const role = this.membership(roomId, userId)?.role;
    return role === "admin" || role === "owner";
  },

  nextRoomSeq(room: Room): number {
    room.lastSeq += 1;
    room.lastActivityAtMs = this.nowMs();
    return room.lastSeq;
  },

  publishRoom(
    roomId: string,
    event: Omit<RoomEvent, "version" | "roomId">,
  ): void {
    const full: RoomEvent = { version: 1, roomId, ...event };
    for (const listener of [...this.listeners]) {
      if (!listener.active || !listener.rooms.has(roomId)) continue;
      listener.onEvent({ kind: "room", event: clone(full) });
    }
  },

  publishUser(
    userId: string,
    event: Omit<UserEvent, "version" | "sentAtMs">,
  ): void {
    const full: UserEvent = { version: 1, sentAtMs: this.nowMs(), ...event };
    for (const listener of [...this.listeners]) {
      if (!listener.active || listener.userId !== userId) continue;
      listener.onEvent({ kind: "user", event: clone(full) });
    }
  },

  publishProject(event: {
    projectId: string;
    seq: number;
    [key: string]: unknown;
  }): void {
    for (const listener of [...this.listeners]) {
      if (!listener.active || !listener.projects.has(event.projectId)) continue;
      listener.onEvent({ kind: "project", event: clone(event) as never });
    }
  },

  createProjectsHost(): MockProjectsHost {
    const roomAccessible = (roomId: string, userId: string): boolean =>
      this.state.members.some(
        (m) => m.roomId === roomId && m.userId === userId,
      );
    return {
      nowMs: () => this.nowMs(),
      nextId: (prefix) => this.nextId(prefix),
      currentUserId: () => this.requireUserId(),
      getUser: (userId) => {
        const u = this.state.users[userId];
        return u
          ? {
              id: u.id,
              handle: u.handle,
              displayName: u.displayName,
              ...(u.avatarUrl ? { avatarUrl: u.avatarUrl } : {}),
            }
          : undefined;
      },
      userByHandle: (handle) => {
        const u = Object.values(this.state.users).find(
          (candidate) =>
            candidate.handle.toLowerCase() === handle.toLowerCase(),
        );
        return u
          ? {
              id: u.id,
              handle: u.handle,
              displayName: u.displayName,
              ...(u.avatarUrl ? { avatarUrl: u.avatarUrl } : {}),
            }
          : undefined;
      },
      workspaceExists: (workspaceId) =>
        this.state.workspaces.some((w) => w.id === workspaceId),
      isWorkspaceMember: (workspaceId, userId) => {
        const workspace = this.state.workspaces.find(
          (w) => w.id === workspaceId,
        );
        return !!workspace && !!this.state.users[userId];
      },
      isWorkspaceAdmin: (workspaceId, userId) => {
        const workspace = this.state.workspaces.find(
          (w) => w.id === workspaceId,
        );
        if (!workspace) return false;
        if (workspace.ownerId === userId) return true;
        const access = this.state.workspaceAccess[workspaceId] as
          | { members?: Array<{ id?: string; userId?: string; role?: string }> }
          | undefined;
        const member = access?.members?.find(
          (m) => (m.id ?? m.userId) === userId,
        );
        return member?.role === "owner" || member?.role === "admin";
      },
      getAttachment: (attachmentId) => {
        const stored = this.state.uploads[attachmentId];
        if (!stored) return undefined;
        const att = stored.attachment;
        return {
          id: att.id,
          filename: att.filename,
          contentType: att.contentType,
          size: att.size,
          downloadUrl: att.downloadUrl,
          ownerId: stored.userId,
          status: att.status,
        };
      },
      resolveLinkTarget: (kind, refId, userId) => {
        if (kind === "external_url") {
          try {
            const parsed = new URL(refId);
            return {
              accessible: true,
              title: `${parsed.hostname}${parsed.pathname}`,
            };
          } catch {
            return { accessible: false };
          }
        }
        if (kind === "message") {
          for (const room of this.state.rooms) {
            if (!roomAccessible(room.id, userId)) continue;
            const msg = (this.state.messages[room.id] ?? []).find(
              (m) => m.id === refId,
            );
            if (!msg || msg.deletedAt) continue;
            return {
              accessible: true,
              title: `#${room.name}`,
              snippet: msg.text.slice(0, 140),
            };
          }
          return { accessible: false };
        }
        if (kind === "room" || kind === "document_room") {
          const room = this.state.rooms.find((r) => r.id === refId);
          if (!room || !roomAccessible(room.id, userId))
            return { accessible: false };
          return { accessible: true, title: room.name };
        }
        if (kind === "forum_post") {
          const post = this.state.forumPosts[refId];
          if (!post || post.deletedAt || !roomAccessible(post.roomId, userId)) {
            return { accessible: false };
          }
          return { accessible: true, title: post.title };
        }
        return { accessible: false };
      },
      resolveMessageSource: (messageId, userId) => {
        for (const room of this.state.rooms) {
          if (!roomAccessible(room.id, userId)) continue;
          const msg = (this.state.messages[room.id] ?? []).find(
            (m) => m.id === messageId,
          );
          if (!msg || msg.deletedAt) continue;
          const filename = msg.attachments?.[0]?.filename;
          return { text: msg.text ?? "", ...(filename ? { filename } : {}) };
        }
        return null;
      },
      publishProject: (event) =>
        this.publishProject(
          event as unknown as {
            projectId: string;
            seq: number;
            [key: string]: unknown;
          },
        ),
      publishUser: (userId, event) =>
        this.publishUser(
          userId,
          event as unknown as Omit<UserEvent, "version" | "sentAtMs">,
        ),
      persist: () => this.persist(),
    };
  },

  publishTyping(roomId: string, userId: string, typing: boolean): void {
    const full = { roomId, userId, typing, sentAtMs: this.nowMs() };
    for (const listener of [...this.listeners]) {
      if (!listener.active || !listener.rooms.has(roomId)) continue;
      listener.onEvent({ kind: "typing", event: { ...full } });
    }
  },

  readStateKey(roomId: string, userId: string): string {
    return `${roomId}:${userId}`;
  },

  defaultAppearance(): AppearancePreferences {
    return defaultAppearance();
  },
} satisfies ThisType<MockBackendInternal>;

import { apiErrors } from "../../../core/api/index.ts";
import type {
  EmptyResponse,
  GetPresenceRequest,
  GetPresenceResponse,
  RealtimeEvent,
  RealtimeSubscriptionHooks,
  SendTypingRequest,
} from "../../../core/api/types.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const realtimeMethods = {
  /* ---------------- RealtimeService ---------------- */

  subscribe(
    rooms: string[],
    onEvent: (event: RealtimeEvent) => void,
    projectIds: string[] = [],
    hooks?: RealtimeSubscriptionHooks,
  ): () => void {
    const userId = this.sessionUserId();
    const roomList = Array.isArray(rooms) ? rooms : [];
    const projectList = Array.isArray(projectIds) ? projectIds : [];
    if (roomList.length > 200) {
      throw apiErrors.invalidArgument(
        "Subscribe to between 0 and 200 rooms",
        "rooms",
      );
    }
    if (roomList.length === 0 && projectList.length === 0) {
      throw apiErrors.invalidArgument(
        "Subscribe to at least one room or project",
        "rooms",
      );
    }
    if (projectList.length > 50) {
      throw apiErrors.invalidArgument(
        "Subscribe to at most 50 projects",
        "projectIds",
      );
    }
    const distinct = [...new Set(roomList)];
    for (const roomId of distinct) this.roomForMember(roomId, userId);
    const distinctProjects = [...new Set(projectList)];
    for (const projectId of distinctProjects) {
      try {
        this.projectsBackend.getProject({ projectId });
      } catch {
        throw apiErrors.notFound("Project not found");
      }
    }
    const listener = {
      rooms: new Set(distinct),
      projects: new Set(distinctProjects),
      userId,
      onEvent,
      active: true,
    };
    this.listeners.add(listener);
    const now = this.nowMs();
    queueMicrotask(() => {
      if (!listener.active) return;
      onEvent({
        kind: "ready",
        ready: { rooms: [...distinct], readyAtMs: now },
      });
      for (const roomId of distinct) hooks?.onSubscribed?.(`room:${roomId}`);
      for (const projectId of distinctProjects) {
        hooks?.onSubscribed?.(`project:${projectId}`);
      }
      for (const roomId of distinct) {
        const room = this.state.rooms.find((r) => r.id === roomId);
        if (!room) continue;
        const memberIds = this.state.members
          .filter((m) => m.roomId === roomId)
          .map((m) => m.userId);
        const online = memberIds.filter((id) => {
          const presence = this.state.users[id]?.presence ?? "online";
          return presence !== "offline";
        });
        onEvent({
          kind: "presence",
          event: { roomId, userIds: online, updatedAtMs: now },
        });
      }
    });
    return () => {
      listener.active = false;
      this.listeners.delete(listener);
    };
  },

  async sendTyping(req: SendTypingRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    this.roomForMember(req.roomId, userId);
    this.publishTyping(req.roomId, userId, !!req.typing);
    return {};
  },

  async getPresence(req: GetPresenceRequest): Promise<GetPresenceResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    this.roomForMember(req.roomId, userId);
    const memberIds = this.state.members
      .filter((m) => m.roomId === req.roomId)
      .map((m) => m.userId);
    const online = memberIds
      .filter((id) => {
        const presence = this.state.users[id]?.presence ?? "online";
        return presence !== "offline";
      })
      .sort();
    return { roomId: req.roomId, userIds: online, updatedAtMs: this.nowMs() };
  },
} satisfies ThisType<MockBackendInternal>;

import { apiErrors } from "../../../core/api/index.ts";
import { normalizeAppearancePreferences } from "../../../core/appearance/preferences.ts";
import type {
  EmptyResponse,
  RefreshSessionResponse,
  RevokeSessionRequest,
  SessionInfo,
  UpdatePreferencesRequest,
  User,
  UserPreferences,
} from "../../../core/api/types.ts";
import { clone, idempotencyKey, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const sessionMethods = {
  /* ---------------- SessionService ---------------- */

  async getMe(): Promise<User> {
    await this.arrive();
    const user = this.requireUser();
    return clone(user);
  },

  async refreshSession(): Promise<RefreshSessionResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const oldToken = this.state.activeToken!;
    const old = this.state.sessions[oldToken]!;
    const token = `ct1_mock_${this.nextId("sess")}`;
    const expiresAt = iso(this.nowMs() + 7 * 24 * 60 * 60 * 1000);
    this.state.sessions[token] = {
      token,
      userId,
      info: {
        ...old.info,
        id: old.info.id,
        expiresAt,
        lastUsedAt: iso(this.nowMs()),
        current: true,
      },
    };
    delete this.state.sessions[oldToken];
    this.state.activeToken = token;
    this.persist();
    return { token, expiresAt };
  },

  async logout(): Promise<EmptyResponse> {
    await this.arrive();
    const token = this.state.activeToken;
    if (token) {
      delete this.state.sessions[token];
      this.state.activeToken = null;
    }
    this.persist();
    return {};
  },

  async logoutAll(): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    for (const [token, session] of Object.entries(this.state.sessions)) {
      if (session.userId === userId) delete this.state.sessions[token];
    }
    this.state.activeToken = null;
    this.persist();
    return {};
  },

  async listSessions(): Promise<{ sessions: SessionInfo[] }> {
    await this.arrive();
    const userId = this.requireUserId();
    const current = this.state.activeToken;
    const sessions = Object.values(this.state.sessions)
      .filter((session) => session.userId === userId)
      .map((session) => this.sessionInfoFor(session, current ?? ""));
    return { sessions: clone(sessions) };
  },

  async revokeSession(req: RevokeSessionRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const entry = Object.entries(this.state.sessions).find(
      ([, session]) =>
        session.userId === userId && session.info.id === req.sessionId,
    );
    if (!entry) throw apiErrors.notFound("Session not found");
    delete this.state.sessions[entry[0]];
    if (entry[0] === this.state.activeToken) this.state.activeToken = null;
    this.publishUser(userId, {
      type: "session_revoked",
      sessionRevoked: { sessionId: req.sessionId, reason: "revoked" },
    });
    this.persist();
    return {};
  },

  async getPreferences(): Promise<UserPreferences> {
    await this.arrive();
    const userId = this.requireUserId();
    const stored = this.state.preferences[userId];
    if (!stored) {
      return { appearance: this.defaultAppearance(), version: 0 };
    }
    return clone(stored);
  },

  async updatePreferences(
    req: UpdatePreferencesRequest,
  ): Promise<UserPreferences> {
    await this.arrive();
    const userId = this.requireUserId();
    const requestId = idempotencyKey(req.clientRequestId, "clientRequestId");
    if (!requestId)
      throw apiErrors.invalidArgument(
        "clientRequestId is required",
        "clientRequestId",
      );
    if (
      typeof req.expectedVersion !== "number" ||
      !Number.isFinite(req.expectedVersion) ||
      req.expectedVersion < 0
    ) {
      throw apiErrors.invalidArgument(
        "expectedVersion must be non-negative",
        "expectedVersion",
      );
    }
    const replayKey = `${userId}:${requestId}`;
    const replayed = this.state.preferenceRequests[replayKey];
    if (replayed) return clone(replayed);
    const current = this.state.preferences[userId] ?? {
      appearance: this.defaultAppearance(),
      version: 0,
    };
    if (req.expectedVersion !== current.version) {
      throw apiErrors.preferenceConflict(current.version);
    }
    const appearance = normalizeAppearancePreferences(req.appearance);
    const next: UserPreferences = {
      appearance,
      version: current.version + 1,
      updatedAt: iso(this.nowMs()),
    };
    this.state.preferences[userId] = next;
    this.state.preferenceRequests[replayKey] = clone(next);
    this.persist();
    return clone(next);
  },
} satisfies ThisType<MockBackendInternal>;

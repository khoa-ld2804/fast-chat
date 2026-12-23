import { STEP_UP_WINDOW_MS } from "../../../core/auth/constants.ts";
import { randomToken, sha256Hex } from "../../../core/auth/hash.ts";
import { totpCode } from "../../../core/auth/totp.ts";
import type {
  AuthMe,
  AuthResult,
  PreviewMail,
  SecurityOverview,
  SessionInfo,
} from "../../../core/auth/types.ts";
import { normalizeEmail } from "../../../core/auth/validation.ts";
import { clone, fail, ok, publicUser } from "./helpers.ts";
import type { BackendContext } from "./runtime.ts";

export interface SessionMethods {
  getMe(): AuthResult<AuthMe>;
  getSecurityOverview(): AuthResult<SecurityOverview>;
  listSessions(): AuthResult<SessionInfo[]>;
  revokeSession(sessionId: string): AuthResult<null>;
  refreshSession(): AuthResult<{ token: string; expiresAt: number }>;
  logout(): AuthResult<null>;
  logoutAll(): AuthResult<null>;
  /** Mock-only preview helpers (never part of the real API). */
  previewOutbox(email?: string): PreviewMail[];
  previewTotpForCurrent(): { code: string; secondsRemaining: number } | null;
}

export function createSessionMethods(ctx: BackendContext): SessionMethods {
  const {
    now,
    load,
    save,
    sessionInfo,
    revokeSessionRecord,
    revokeOtherSessions,
    requireAuthAt,
    buildOverview,
  } = ctx;

  return {
    getMe() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      auth.value.session.lastUsedAt = at;
      const me: AuthMe = {
        user: publicUser(auth.value.user),
        session: sessionInfo(state, auth.value.session),
        authMethod: auth.value.session.authMethod,
        mfaVerified: auth.value.session.mfaVerified,
        expiresAt: auth.value.session.expiresAt,
        stepUpExpiresAt: auth.value.session.stepUpAt + STEP_UP_WINDOW_MS,
      };
      save(state);
      return ok(me);
    },

    getSecurityOverview() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const overview = buildOverview(
        state,
        auth.value.user,
        auth.value.session,
        at,
      );
      save(state);
      return ok(overview);
    },

    listSessions() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      save(state);
      return ok(
        state.sessions
          .filter(
            (entry) =>
              entry.userId === auth.value.user.id &&
              entry.revokedAt === null &&
              entry.expiresAt > at,
          )
          .map((entry) => sessionInfo(state, entry))
          .sort(
            (a, b) =>
              Number(b.current) - Number(a.current) ||
              b.lastUsedAt - a.lastUsedAt,
          ),
      );
    },

    revokeSession(sessionId) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const target = state.sessions.find(
        (entry) =>
          entry.id === sessionId && entry.userId === auth.value.user.id,
      );
      if (!target || target.revokedAt !== null) {
        save(state);
        return fail("not_found");
      }
      target.revokedAt = at;
      if (target.id === auth.value.session.id) state.activeTokenHash = null;
      save(state);
      return ok(null);
    },

    refreshSession() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const token = randomToken("ct1_", 32);
      auth.value.session.tokenHash = sha256Hex(token);
      auth.value.session.lastUsedAt = at;
      state.activeTokenHash = auth.value.session.tokenHash;
      save(state);
      return ok({ token, expiresAt: auth.value.session.expiresAt });
    },

    logout() {
      const at = now();
      const state = load();
      if (state.activeTokenHash) {
        const session = state.sessions.find(
          (entry) => entry.tokenHash === state.activeTokenHash,
        );
        if (session) revokeSessionRecord(session, at);
      }
      state.activeTokenHash = null;
      save(state);
      return ok(null);
    },

    logoutAll() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      revokeOtherSessions(state, auth.value.user.id, null, at);
      state.activeTokenHash = null;
      save(state);
      return ok(null);
    },

    previewOutbox(emailInput) {
      const state = load();
      const email = emailInput ? normalizeEmail(emailInput) : null;
      return clone(
        state.outbox
          .filter((mail) => !email || mail.to === email)
          .slice()
          .reverse(),
      );
    },

    previewTotpForCurrent() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) return null;
      const totp = state.totp[auth.value.user.id];
      if (!totp) return null;
      const stepSeconds = 30;
      return {
        code: totpCode(totp.secretBase32, at),
        secondsRemaining: stepSeconds - (Math.floor(at / 1000) % stepSeconds),
      };
    },
  };
}

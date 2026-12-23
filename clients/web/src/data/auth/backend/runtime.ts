import {
  MAX_SESSIONS,
  SESSION_TTL_MS,
  STEP_UP_WINDOW_MS,
} from "../../../core/auth/constants.ts";
import { makeDeviceId } from "../../../core/auth/flows.ts";
import {
  base64UrlEncode,
  randomBytes,
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
} from "../../../core/auth/hash.ts";
import type {
  AuthMethod,
  AuthResult,
  PreviewMail,
  SessionGrant,
  SessionInfo,
} from "../../../core/auth/types.ts";
import { suggestHandle } from "../../../core/auth/validation.ts";
import {
  fail,
  hashPassword,
  makeSalt,
  newId,
  ok,
  publicUser,
  sanitizeDeviceName,
  sanitizeUserAgent,
  validDeviceId,
} from "./helpers.ts";
import { createSecurityHelpers, type SecurityHelpers } from "./security.ts";
import {
  AUTH_STORAGE_KEY,
  DEMO_AUTH_EMAIL,
  DEMO_AUTH_PASSWORD,
  emptyState,
  SCHEMA_VERSION,
  type MockAuthEnv,
  type MockAuthState,
  type StoredSession,
  type StoredToken,
  type StoredUser,
  type StorageLike,
} from "./types.ts";

export interface AuthContext {
  state: MockAuthState;
  session: StoredSession;
  user: StoredUser;
  at: number;
}

export interface BackendContext extends SecurityHelpers {
  storageKey: string;
  now: () => number;
  random: (length: number) => Uint8Array;
  getUserAgent: () => string;
  load: () => MockAuthState;
  save: (state: MockAuthState) => void;
  findUser: (state: MockAuthState, id: string) => StoredUser | undefined;
  findUserByEmail: (
    state: MockAuthState,
    email: string,
  ) => StoredUser | undefined;
  uniqueHandle: (state: MockAuthState, source: string) => string;
  queueMail: (
    state: MockAuthState,
    mail: Omit<PreviewMail, "id" | "createdAt">,
    at: number,
  ) => void;
  queueSecurityNotice: (
    state: MockAuthState,
    user: StoredUser,
    subject: string,
    at: number,
  ) => void;
  issueEmailToken: (
    state: MockAuthState,
    userId: string,
    purpose: StoredToken["purpose"],
    rawToken: string,
    ttlMs: number,
    at: number,
  ) => void;
  findEmailToken: (
    state: MockAuthState,
    rawToken: string,
    purpose: StoredToken["purpose"],
    at: number,
  ) => StoredToken | null;
  sessionInfo: (state: MockAuthState, session: StoredSession) => SessionInfo;
  toGrant: (
    state: MockAuthState,
    session: StoredSession,
    rawToken: string,
    user: StoredUser,
  ) => SessionGrant;
  revokeSessionRecord: (session: StoredSession, at: number) => void;
  revokeOtherSessions: (
    state: MockAuthState,
    userId: string,
    keepSessionId: string | null,
    at: number,
  ) => void;
  issueSession: (
    state: MockAuthState,
    user: StoredUser,
    authMethod: AuthMethod,
    mfaVerified: boolean,
    device: { deviceId?: string; deviceName?: string } | null,
    at: number,
  ) => { session: StoredSession; rawToken: string };
  requireAuthAt: (state: MockAuthState, at: number) => AuthResult<AuthContext>;
  requireStepUp: (ctx: AuthContext) => AuthResult<AuthContext>;
}

export function createBackendContext(
  storage: StorageLike,
  env: MockAuthEnv = {},
): BackendContext {
  const now = env.now ?? (() => Date.now());
  const random = env.randomBytes ?? randomBytes;
  const getUserAgent = env.getUserAgent ?? (() => "");
  const storageKey = AUTH_STORAGE_KEY;

  function seedDemoUser(state: MockAuthState, at: number): MockAuthState {
    if (!env.seedDemo) return state;
    if (state.users.some((user) => user.email === DEMO_AUTH_EMAIL))
      return state;
    const salt = makeSalt(random);
    state.users.push({
      id: "usr_demo_alex",
      email: DEMO_AUTH_EMAIL,
      handle: state.users.some((user) => user.handle === "alex")
        ? uniqueHandle(state, "alex")
        : "alex",
      displayName: "Alex Kim",
      emailVerified: true,
      createdAt: at - 30 * 24 * 60 * 60 * 1000,
      passwordHash: hashPassword(DEMO_AUTH_PASSWORD, salt),
      passwordSalt: salt,
    });
    return state;
  }

  function freshState(): MockAuthState {
    return seedDemoUser(emptyState(), now());
  }

  function load(): MockAuthState {
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return freshState();
      const parsed = JSON.parse(raw) as Partial<MockAuthState>;
      if (
        !parsed ||
        parsed.v !== SCHEMA_VERSION ||
        !Array.isArray(parsed.users) ||
        !Array.isArray(parsed.sessions)
      ) {
        return freshState();
      }
      const base = emptyState();
      return seedDemoUser(
        {
          ...base,
          ...parsed,
          v: SCHEMA_VERSION,
          outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
          loginFailures: Array.isArray(parsed.loginFailures)
            ? parsed.loginFailures
            : [],
          oidcStates: Array.isArray(parsed.oidcStates) ? parsed.oidcStates : [],
          authCodes: Array.isArray(parsed.authCodes) ? parsed.authCodes : [],
          challenges: Array.isArray(parsed.challenges) ? parsed.challenges : [],
          identities: Array.isArray(parsed.identities) ? parsed.identities : [],
          passkeys: Array.isArray(parsed.passkeys) ? parsed.passkeys : [],
          tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
          ceremonies: Array.isArray(parsed.ceremonies) ? parsed.ceremonies : [],
          recoveryCodes: parsed.recoveryCodes ?? {},
          totp: parsed.totp ?? {},
        },
        now(),
      );
    } catch {
      return freshState();
    }
  }

  function save(state: MockAuthState): void {
    try {
      storage.setItem(storageKey, JSON.stringify(state));
    } catch {
      /* Storage may be unavailable or full; keep in-memory behavior for the call. */
    }
  }

  function findUser(state: MockAuthState, id: string): StoredUser | undefined {
    return state.users.find((user) => user.id === id);
  }

  function findUserByEmail(
    state: MockAuthState,
    email: string,
  ): StoredUser | undefined {
    return state.users.find((user) => user.email === email);
  }

  function uniqueHandle(state: MockAuthState, source: string): string {
    const candidate = suggestHandle(source);
    if (!state.users.some((user) => user.handle === candidate))
      return candidate;
    for (let i = 2; i < 1000; i++) {
      const suffix = `_${i}`;
      const next = `${candidate.slice(0, 32 - suffix.length)}${suffix}`;
      if (!state.users.some((user) => user.handle === next)) return next;
    }
    return `${candidate.slice(0, 23)}_${base64UrlEncode(random(4))
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "x")
      .slice(0, 8)}`;
  }

  function queueMail(
    state: MockAuthState,
    mail: Omit<PreviewMail, "id" | "createdAt">,
    at: number,
  ): void {
    state.outbox.push({
      ...mail,
      id: newId("mail_", random, 8),
      createdAt: at,
    });
    if (state.outbox.length > 30)
      state.outbox.splice(0, state.outbox.length - 30);
  }

  function queueSecurityNotice(
    state: MockAuthState,
    user: StoredUser,
    subject: string,
    at: number,
  ): void {
    queueMail(
      state,
      {
        kind: "security_notice",
        to: user.email,
        subject,
        link: null,
        expiresAt: null,
      },
      at,
    );
  }

  function issueEmailToken(
    state: MockAuthState,
    userId: string,
    purpose: StoredToken["purpose"],
    rawToken: string,
    ttlMs: number,
    at: number,
  ): void {
    for (const token of state.tokens) {
      if (
        token.userId === userId &&
        token.purpose === purpose &&
        token.usedAt === null
      ) {
        token.usedAt = at;
      }
    }
    state.tokens.push({
      hash: sha256Hex(rawToken),
      userId,
      purpose,
      expiresAt: at + ttlMs,
      usedAt: null,
    });
    // Keep the token table bounded.
    if (state.tokens.length > 120)
      state.tokens.splice(0, state.tokens.length - 120);
  }

  function findEmailToken(
    state: MockAuthState,
    rawToken: string,
    purpose: StoredToken["purpose"],
    at: number,
  ): StoredToken | null {
    if (!rawToken) return null;
    const hash = sha256Hex(rawToken);
    const token = state.tokens.find(
      (entry) =>
        entry.purpose === purpose && timingSafeEqualHex(entry.hash, hash),
    );
    if (!token || token.usedAt !== null || token.expiresAt <= at) return null;
    return token;
  }

  function sessionInfo(
    state: MockAuthState,
    session: StoredSession,
  ): SessionInfo {
    return {
      id: session.id,
      deviceId: session.deviceId,
      deviceName: session.deviceName,
      userAgent: session.userAgent,
      authMethod: session.authMethod,
      mfaVerified: session.mfaVerified,
      createdAt: session.createdAt,
      lastUsedAt: session.lastUsedAt,
      expiresAt: session.expiresAt,
      current: session.tokenHash === state.activeTokenHash,
    };
  }

  function toGrant(
    state: MockAuthState,
    session: StoredSession,
    rawToken: string,
    user: StoredUser,
  ): SessionGrant {
    return {
      token: rawToken,
      sessionId: session.id,
      expiresAt: session.expiresAt,
      user: publicUser(user),
      authMethod: session.authMethod,
      mfaVerified: session.mfaVerified,
      emailVerified: user.emailVerified,
      stepUpExpiresAt: session.stepUpAt + STEP_UP_WINDOW_MS,
    };
  }

  function revokeSessionRecord(session: StoredSession, at: number): void {
    if (session.revokedAt === null) session.revokedAt = at;
  }

  function revokeOtherSessions(
    state: MockAuthState,
    userId: string,
    keepSessionId: string | null,
    at: number,
  ): void {
    for (const session of state.sessions) {
      if (session.userId !== userId || session.revokedAt !== null) continue;
      if (keepSessionId !== null && session.id === keepSessionId) continue;
      revokeSessionRecord(session, at);
    }
  }

  function issueSession(
    state: MockAuthState,
    user: StoredUser,
    authMethod: AuthMethod,
    mfaVerified: boolean,
    device: { deviceId?: string; deviceName?: string } | null,
    at: number,
  ): { session: StoredSession; rawToken: string } {
    const rawToken = randomToken("ct1_", 32);
    const deviceId = validDeviceId(device?.deviceId) ?? state.deviceId ?? "";
    const created: StoredSession = {
      id: newId("ses_", random),
      userId: user.id,
      tokenHash: sha256Hex(rawToken),
      deviceId: deviceId || makeDeviceId(random),
      deviceName: sanitizeDeviceName(device?.deviceName),
      userAgent: sanitizeUserAgent(getUserAgent()),
      authMethod,
      mfaVerified,
      createdAt: at,
      lastUsedAt: at,
      expiresAt: at + SESSION_TTL_MS,
      stepUpAt: at,
      revokedAt: null,
    };
    state.sessions.push(created);
    state.activeTokenHash = created.tokenHash;

    // Session cap: revoke oldest active sessions beyond MAX_SESSIONS.
    const active = state.sessions
      .filter(
        (session) =>
          session.userId === user.id &&
          session.revokedAt === null &&
          session.expiresAt > at,
      )
      .sort((a, b) => b.createdAt - a.createdAt);
    for (const stale of active.slice(MAX_SESSIONS))
      revokeSessionRecord(stale, at);

    return { session: created, rawToken };
  }

  function requireAuthAt(
    state: MockAuthState,
    at: number,
  ): AuthResult<AuthContext> {
    if (!state.activeTokenHash) return fail("unauthenticated");
    const session = state.sessions.find(
      (entry) => entry.tokenHash === state.activeTokenHash,
    );
    if (!session) return fail("unauthenticated");
    if (session.revokedAt !== null) return fail("session_revoked");
    if (session.expiresAt <= at) return fail("session_expired");
    const user = findUser(state, session.userId);
    if (!user) return fail("unauthenticated");
    return ok({ state, session, user, at });
  }

  function requireStepUp(ctx: AuthContext): AuthResult<AuthContext> {
    if (ctx.at - ctx.session.stepUpAt > STEP_UP_WINDOW_MS)
      return fail("step_up_required");
    return ok(ctx);
  }

  const secure = createSecurityHelpers({ random, sessionInfo });

  return {
    storageKey,
    now,
    random,
    getUserAgent,
    load,
    save,
    findUser,
    findUserByEmail,
    uniqueHandle,
    queueMail,
    queueSecurityNotice,
    issueEmailToken,
    findEmailToken,
    sessionInfo,
    toGrant,
    revokeSessionRecord,
    revokeOtherSessions,
    issueSession,
    requireAuthAt,
    requireStepUp,
    ...secure,
  };
}

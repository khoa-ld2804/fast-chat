/* Framework-agnostic client-side auth/session controller.
 *
 * Owns the browser session token persistence, the current-user snapshot and
 * the mock backend lifecycle. UI components never touch localStorage or the
 * backend directly — they subscribe through `data/auth/qwik` hooks and call
 * these methods. Swapping in a real Connect client later means replacing the
 * backend inside this controller only. */

import {
  deviceLabelFromUserAgent,
  type FieldError,
} from "../../core/auth/flows.ts";
import type {
  AuthError,
  AuthErrorReason,
  AuthMe,
  AuthOutcome,
  AuthResult,
  AuthSnapshot,
  AuthUser,
  LoginOutcome,
  MfaMethod,
  OidcIntent,
  PasskeyAssertionOutcome,
  PasskeyInfo,
  SecurityOverview,
  SessionGrant,
  SessionOutcome,
  StepUpProof,
  TotpEnrollment,
} from "../../core/auth/types.ts";
import { INITIAL_AUTH_SNAPSHOT } from "../../core/auth/types.ts";
import {
  createMockAuthBackend,
  createMemoryStorage,
  type MockAuthBackend,
  type StorageLike,
} from "./backend.ts";

export const AUTH_TOKEN_KEY = "chat.auth.token.v1";

const ANONYMOUS: AuthSnapshot = {
  status: "anonymous",
  user: null,
  session: null,
  stepUpExpiresAt: null,
};

export interface AuthControllerEnv {
  storage?: StorageLike | null;
  now?: () => number;
  randomBytes?: (length: number) => Uint8Array;
  getUserAgent?: () => string;
  /** Seed the preview demo account (enabled for the browser singleton). */
  seedDemo?: boolean;
}

/** Auth errors that mean the local session is gone and the UI must reset. */
const SESSION_ENDING: ReadonlySet<AuthErrorReason> = new Set([
  "session_expired",
  "session_revoked",
  "unauthenticated",
]);

export function isSessionEnding(
  error: Pick<AuthError, "reason"> | null | undefined,
): boolean {
  return Boolean(error && SESSION_ENDING.has(error.reason));
}

function defaultStorage(): StorageLike {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* Access can throw under sandboxed/private storage. */
  }
  return createMemoryStorage();
}

export interface AuthController {
  readonly backend: MockAuthBackend;
  getSnapshot(): AuthSnapshot;
  subscribe(listener: (snapshot: AuthSnapshot) => void): () => void;
  hydrate(): void;
  reloadFromStorage(): void;
  getDevice(): { deviceId: string; deviceName: string };
  /* Account */
  register(input: {
    email: string;
    password: string;
    handle: string;
    displayName: string;
  }): AuthResult<{ fieldErrors?: FieldError[] }>;
  login(email: string, password: string): AuthResult<LoginOutcome>;
  completeMfa(
    challengeToken: string,
    method: MfaMethod,
    code: string,
  ): AuthResult<SessionOutcome>;
  loginWithPasskey(): AuthResult<PasskeyAssertionOutcome>;
  /** Start OIDC login or link intent; returns the authorize URL to visit. */
  beginOidcAuth(
    providerId: string,
    intent: OidcIntent,
  ): AuthResult<{ authorizeUrl: string; expiresAt: number }>;
  verifyEmail(token: string): AuthResult<AuthUser>;
  resendVerificationEmail(email: string): AuthResult<null>;
  requestPasswordReset(email: string): AuthResult<null>;
  resetPassword(token: string, newPassword: string): AuthResult<null>;
  logout(): void;
  logoutAll(): AuthResult<null>;
  /* Security */
  getSecurityOverview(): AuthResult<SecurityOverview>;
  changePassword(
    currentPassword: string,
    newPassword: string,
  ): AuthResult<null>;
  beginTotpEnrollment(): AuthResult<TotpEnrollment>;
  confirmTotpEnrollment(
    ceremonyId: string,
    code: string,
  ): AuthResult<{ recoveryCodes: string[] }>;
  disableTotp(method: MfaMethod, code: string): AuthResult<null>;
  regenerateRecoveryCodes(
    method: MfaMethod,
    code: string,
  ): AuthResult<{ recoveryCodes: string[] }>;
  addPasskey(name: string): AuthResult<PasskeyInfo>;
  removePasskey(passkeyId: string): AuthResult<null>;
  stepUp(proof: StepUpProof): AuthResult<{ stepUpExpiresAt: number }>;
  stepUpWithPasskey(): AuthResult<{ stepUpExpiresAt: number }>;
  revokeSession(sessionId: string): AuthResult<null>;
  linkOidc(
    providerId: string,
  ): AuthResult<{ startUrl: string; expiresAt: number }>;
  unlinkOidc(providerId: string): AuthResult<null>;
  exchangeOidcCallback(code: string, state: string): AuthResult<AuthOutcome>;
  refreshSession(): AuthResult<null>;
}

export function createAuthController(
  env: AuthControllerEnv = {},
): AuthController {
  const storage =
    env.storage === undefined
      ? defaultStorage()
      : (env.storage ?? createMemoryStorage());
  const userAgent =
    env.getUserAgent ??
    (() => (typeof navigator !== "undefined" ? navigator.userAgent : ""));
  const backend = createMockAuthBackend(storage, {
    now: env.now,
    randomBytes: env.randomBytes,
    getUserAgent: userAgent,
    seedDemo: env.seedDemo,
  });
  const listeners = new Set<(snapshot: AuthSnapshot) => void>();
  let snapshot: AuthSnapshot = INITIAL_AUTH_SNAPSHOT;
  let hydrated = false;

  function readToken(): string | null {
    try {
      return storage.getItem(AUTH_TOKEN_KEY);
    } catch {
      return null;
    }
  }

  function writeToken(token: string | null): void {
    try {
      if (token) storage.setItem(AUTH_TOKEN_KEY, token);
      else storage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      /* Session stays in memory for this tab. */
    }
  }

  function emit(next: AuthSnapshot): void {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
  }

  function setAnonymous(): void {
    writeToken(null);
    emit(ANONYMOUS);
  }

  function snapshotFromGrant(grant: SessionGrant): AuthSnapshot {
    return {
      status: "authenticated",
      user: grant.user,
      session: {
        sessionId: grant.sessionId,
        expiresAt: grant.expiresAt,
        user: grant.user,
        authMethod: grant.authMethod,
        mfaVerified: grant.mfaVerified,
        emailVerified: grant.emailVerified,
        stepUpExpiresAt: grant.stepUpExpiresAt,
      },
      stepUpExpiresAt: grant.stepUpExpiresAt,
    };
  }

  function snapshotFromMe(me: AuthMe): AuthSnapshot {
    return {
      status: "authenticated",
      user: me.user,
      session: {
        sessionId: me.session.id,
        expiresAt: me.expiresAt,
        user: me.user,
        authMethod: me.authMethod,
        mfaVerified: me.mfaVerified,
        emailVerified: me.user.emailVerified,
        stepUpExpiresAt: me.stepUpExpiresAt,
      },
      stepUpExpiresAt: me.stepUpExpiresAt,
    };
  }

  function acceptGrant(grant: SessionGrant): void {
    writeToken(grant.token);
    emit(snapshotFromGrant(grant));
  }

  /** Clear local state when the backend reports the session has ended. */
  function settle<T>(result: AuthResult<T>): AuthResult<T> {
    if (!result.ok && isSessionEnding(result.error)) setAnonymous();
    return result;
  }

  /** Notify security/account hooks that persisted state changed. */
  function touch(): void {
    if (snapshot.status !== "authenticated") return;
    emit({ ...snapshot });
  }

  function getDevice(): { deviceId: string; deviceName: string } {
    return {
      deviceId: backend.ensureDeviceId(),
      deviceName: deviceLabelFromUserAgent(userAgent()),
    };
  }

  function hydrate(): void {
    if (hydrated) return;
    hydrated = true;
    backend.ensureDeviceId();
    const token = readToken();
    if (!token) {
      emit(ANONYMOUS);
      return;
    }
    reloadFromStorage();
  }

  function reloadFromStorage(): void {
    const token = readToken();
    if (!token) {
      emit(ANONYMOUS);
      return;
    }
    const result = backend.resume(token);
    if (result.ok) {
      emit(snapshotFromMe(result.value));
    } else {
      writeToken(null);
      emit(ANONYMOUS);
    }
  }

  /** After a step-up, reflect the refreshed window in the shared snapshot. */
  function updateStepUp(expiresAt: number): void {
    if (snapshot.status !== "authenticated" || !snapshot.session) return;
    emit({
      ...snapshot,
      stepUpExpiresAt: expiresAt,
      session: { ...snapshot.session, stepUpExpiresAt: expiresAt },
    });
  }

  const controller: AuthController = {
    backend,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hydrate,
    reloadFromStorage,
    getDevice,

    register(input) {
      return backend.registerEmail(input);
    },

    login(email, password) {
      const result = backend.loginEmail(email, password, getDevice());
      if (result.ok && result.value.kind === "session")
        acceptGrant(result.value.grant);
      return settle(result);
    },

    completeMfa(challengeToken, method, code) {
      const result = backend.completeMfa(
        challengeToken,
        method,
        code,
        getDevice(),
      );
      if (result.ok) acceptGrant(result.value.grant);
      return settle(result);
    },

    beginOidcAuth(providerId, intent) {
      if (intent === "login") {
        const result = backend.beginOidcAuth(providerId, "login");
        if (!result.ok) return result;
        return {
          ok: true,
          value: {
            authorizeUrl: result.value.authorizeUrl,
            expiresAt: result.value.expiresAt,
          },
        };
      }
      const result = settle(backend.beginOidcLink(providerId));
      if (!result.ok) return result;
      return {
        ok: true,
        value: {
          authorizeUrl: result.value.startUrl,
          expiresAt: result.value.expiresAt,
        },
      };
    },

    loginWithPasskey() {
      const begin = backend.beginPasskeyAssertion("login", getDevice());
      if (!begin.ok) return settle(begin);
      const finish = backend.finishPasskeyAssertion(begin.value.ceremonyId);
      if (finish.ok && finish.value.kind === "session")
        acceptGrant(finish.value.grant);
      return settle(finish);
    },

    verifyEmail(token) {
      return settle(backend.verifyEmail(token));
    },

    resendVerificationEmail(email) {
      return backend.resendVerificationEmail(email);
    },

    requestPasswordReset(email) {
      return backend.requestPasswordReset(email);
    },

    resetPassword(token, newPassword) {
      const result = backend.resetPassword(token, newPassword);
      if (result.ok) setAnonymous();
      return result;
    },

    logout() {
      backend.logout();
      setAnonymous();
    },

    logoutAll() {
      const result = backend.logoutAll();
      if (result.ok) setAnonymous();
      return settle(result);
    },

    getSecurityOverview() {
      return settle(backend.getSecurityOverview());
    },

    changePassword(currentPassword, newPassword) {
      const result = settle(
        backend.changePassword(currentPassword, newPassword),
      );
      if (result.ok) touch();
      return result;
    },

    beginTotpEnrollment() {
      return settle(backend.beginTotpEnrollment());
    },

    confirmTotpEnrollment(ceremonyId, code) {
      const result = settle(backend.confirmTotpEnrollment(ceremonyId, code));
      if (result.ok) touch();
      return result;
    },

    disableTotp(method, code) {
      const result = settle(backend.disableTotp(method, code));
      if (result.ok) touch();
      return result;
    },

    regenerateRecoveryCodes(method, code) {
      const result = settle(backend.regenerateRecoveryCodes(method, code));
      if (result.ok) touch();
      return result;
    },

    addPasskey(name) {
      const begin = settle(backend.beginPasskeyRegistration());
      if (!begin.ok) return begin;
      const finish = settle(
        backend.finishPasskeyRegistration(begin.value.ceremonyId, name),
      );
      if (finish.ok) touch();
      return finish;
    },

    removePasskey(passkeyId) {
      const result = settle(backend.deletePasskey(passkeyId));
      if (result.ok) touch();
      return result;
    },

    stepUp(proof) {
      const result = settle(backend.stepUp(proof));
      if (result.ok) updateStepUp(result.value.stepUpExpiresAt);
      return result;
    },

    stepUpWithPasskey() {
      const begin = settle(backend.beginPasskeyAssertion("step_up"));
      if (!begin.ok) return begin;
      const finish = settle(
        backend.finishPasskeyAssertion(begin.value.ceremonyId),
      );
      if (!finish.ok) return finish;
      if (finish.value.kind !== "step_up")
        return { ok: false, error: { reason: "invalid_ceremony" } };
      updateStepUp(finish.value.stepUpExpiresAt);
      return {
        ok: true,
        value: { stepUpExpiresAt: finish.value.stepUpExpiresAt },
      };
    },

    revokeSession(sessionId) {
      const result = settle(backend.revokeSession(sessionId));
      if (result.ok) touch();
      return result;
    },

    linkOidc(providerId) {
      const result = settle(backend.beginOidcLink(providerId));
      if (result.ok) touch();
      return result;
    },

    unlinkOidc(providerId) {
      const result = settle(backend.unlinkOidcIdentity(providerId));
      if (result.ok) touch();
      return result;
    },

    exchangeOidcCallback(code, state) {
      const result = backend.exchangeAuthCode(code, state, getDevice());
      if (result.ok && result.value.kind === "session")
        acceptGrant(result.value.grant);
      return settle(result);
    },

    refreshSession() {
      const result = settle(backend.refreshSession());
      if (result.ok) {
        writeToken(result.value.token);
        touch();
      }
      return result.ok ? { ok: true, value: null } : result;
    },
  };

  return controller;
}

/* ------------------------- shared browser singleton ---------------------- */

export type AnyAuthController =
  | AuthController
  | import("../api/remote-auth.ts").RemoteAuthController;

let browserController: AuthController | null = null;

/** Single mock controller per tab (pure Node tests / mock mode). The Qwik
 * layer chooses the real remote controller in browser real mode. */
export function getAuthController(): AuthController {
  if (!browserController)
    browserController = createAuthController({ seedDemo: true });
  return browserController;
}

export const AUTH_EVENT = "chat:auth-change";
export type { OidcIntent };

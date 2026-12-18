/* Real backend auth controller adapter (ConnectRPC). Mirrors the mock
 * AuthController contract but returns Promises; UI handlers already run inside
 * async QRLs and await `authActions()` results. Token persistence shares the
 * `chat.auth.token.v1` key with the remote API transport. */
import type {
  AuthError,
  AuthErrorReason,
  AuthMe,
  AuthOutcome,
  AuthResult,
  AuthSnapshot,
  AuthUser,
  LinkedIdentity,
  LoginOutcome,
  MfaMethod,
  OidcIntent,
  OidcProvider,
  PasskeyAssertionOutcome,
  PasskeyInfo,
  SecurityOverview,
  SessionGrant,
  SessionInfo,
  StepUpProof,
  TotpEnrollment,
  PendingSecurityAction,
} from "../../core/auth/types.ts";
import { INITIAL_AUTH_SNAPSHOT } from "../../core/auth/types.ts";
import { deviceLabelFromUserAgent, type FieldError } from "../../core/auth/flows.ts";
import type {
  ChatApi,
  AuthResult as ApiAuthResult,
  User as ApiUser,
} from "../../core/api/types.ts";
import { ChatApiError } from "../../core/api/errors.ts";
import { createRemoteChatApi } from "./remote.ts";
import { getAuthToken, setAuthToken } from "./remote-config.ts";

const PENDING_EMAIL_KEY = "chat.auth.pendingEmail.v1";

function rememberPendingEmail(email: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PENDING_EMAIL_KEY, email.trim().toLowerCase());
    }
  } catch {
    /* storage unavailable */
  }
}

function readPendingEmail(): string {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem(PENDING_EMAIL_KEY) ?? "";
    }
  } catch {
    /* storage unavailable */
  }
  return "";
}

const ANONYMOUS: AuthSnapshot = {
  status: "anonymous",
  user: null,
  session: null,
  stepUpExpiresAt: null,
};

const SESSION_ENDING: ReadonlySet<AuthErrorReason> = new Set([
  "session_expired",
  "session_revoked",
  "unauthenticated",
  "invalid_token",
]);

const DEVICE_KEY = "chat.auth.device-id.v1";
const KNOWN_REASONS: ReadonlySet<string> = new Set([
  "invalid_email",
  "invalid_password",
  "invalid_handle",
  "invalid_display_name",
  "invalid_passkey_name",
  "invalid_code",
  "invalid_token",
  "invalid_grant",
  "invalid_request",
  "invalid_credentials",
  "invalid_ceremony",
  "email_not_verified",
  "email_taken",
  "handle_taken",
  "step_up_required",
  "rate_limited",
  "overloaded",
  "mfa_challenge_expired",
  "ceremony_expired",
  "passkey_exists",
  "passkey_limit",
  "passkey_unsupported",
  "last_auth_method",
  "identity_linked_elsewhere",
  "identity_not_linked",
  "oidc_link_required",
  "oidc_provider_unavailable",
  "oidc_failed",
  "session_expired",
  "session_revoked",
  "unauthenticated",
  "not_found",
]);

function toAuthError(error: unknown): AuthError {
  if (error instanceof ChatApiError) {
    let reason = error.reason;
    if (reason === "not_implemented") reason = "invalid_request";
    if (reason === "unavailable" || reason === "internal") reason = "overloaded";
    const mapped = (KNOWN_REASONS.has(reason) ? reason : "invalid_request") as AuthErrorReason;
    return {
      reason: mapped,
      ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
    };
  }
  return { reason: "overloaded" };
}

async function run<T>(fn: () => Promise<T>): Promise<AuthResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    return { ok: false, error: toAuthError(error) };
  }
}

function parseIsoMs(value: string | undefined): number {
  if (!value) return 0;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : 0;
}

function toAuthUser(user: ApiUser): AuthUser {
  return {
    id: user.id,
    email: user.email ?? "",
    handle: user.handle,
    displayName: user.displayName,
    emailVerified: !!user.emailVerified,
    createdAt: parseIsoMs(user.createdAt),
  };
}

function toGrant(session: NonNullable<ApiAuthResult["session"]>): SessionGrant {
  return {
    token: session.token,
    sessionId: session.sessionId,
    expiresAt: parseIsoMs(session.expiresAt),
    user: toAuthUser(session.user),
    authMethod: session.authMethod,
    mfaVerified: session.mfaVerified,
    emailVerified: session.emailVerified,
    stepUpExpiresAt: parseIsoMs(session.stepUpExpiresAt),
  };
}

function toSessionInfo(s: {
  id: string;
  deviceId: string;
  deviceName?: string;
  userAgent?: string;
  authMethod: "password" | "passkey" | "oidc";
  mfaVerified: boolean;
  createdAt?: string;
  lastUsedAt?: string;
  expiresAt?: string;
  current: boolean;
}): SessionInfo {
  return {
    id: s.id,
    deviceId: s.deviceId,
    deviceName: s.deviceName ?? "Web",
    userAgent: s.userAgent ?? "",
    authMethod: s.authMethod,
    mfaVerified: s.mfaVerified,
    createdAt: parseIsoMs(s.createdAt),
    lastUsedAt: parseIsoMs(s.lastUsedAt),
    expiresAt: parseIsoMs(s.expiresAt),
    current: s.current,
  };
}

function toPasskeyInfo(p: {
  id: string;
  name: string;
  transports: string[];
  backupEligible: boolean;
  backupState: boolean;
  createdAt: string;
  lastUsedAt?: string;
}): PasskeyInfo {
  return {
    id: p.id,
    name: p.name,
    transports: p.transports,
    backupEligible: p.backupEligible,
    backupState: p.backupState,
    createdAt: parseIsoMs(p.createdAt),
    lastUsedAt: p.lastUsedAt ? parseIsoMs(p.lastUsedAt) : null,
  };
}

function readDeviceId(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const existing = localStorage.getItem(DEVICE_KEY);
      if (existing) return existing;
      const id = `web-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(DEVICE_KEY, id);
      return id;
    }
  } catch {
    /* ignore */
  }
  return "web";
}

export interface RemoteAuthBackend {
  storageKey: string;
  ensureDeviceId(): string;
  registerEmail(input: {
    email: string;
    password: string;
    handle: string;
    displayName: string;
  }): Promise<AuthResult<{ fieldErrors?: FieldError[] }>>;
  loginEmail(
    email: string,
    password: string,
    device: { deviceId?: string; deviceName?: string },
  ): Promise<AuthResult<LoginOutcome>>;
  resume(token: string): Promise<AuthResult<AuthMe>>;
  verifyEmail(token: string): Promise<AuthResult<AuthUser>>;
  resendVerificationEmail(email: string): Promise<AuthResult<null>>;
  requestPasswordReset(email: string): Promise<AuthResult<null>>;
  resetPassword(token: string, newPassword: string): Promise<AuthResult<null>>;
  changePassword(currentPassword: string, newPassword: string): Promise<AuthResult<null>>;
  completeMfa(
    challengeToken: string,
    method: MfaMethod,
    code: string,
    device: { deviceId?: string; deviceName?: string },
  ): Promise<AuthResult<{ kind: "session"; grant: SessionGrant }>>;
  listOidcProviders(): OidcProvider[];
  beginOidcAuth(
    providerId: string,
    intent: OidcIntent,
  ): Promise<AuthResult<{ authorizeUrl: string; expiresAt: number }>>;
  exchangeAuthCode(
    code: string,
    state: string,
    device: { deviceId?: string; deviceName?: string } | null,
  ): Promise<AuthResult<AuthOutcome>>;
  beginPasskeyRegistration(
    name: string,
    device: { deviceId?: string; deviceName?: string },
  ): Promise<AuthResult<{ ceremonyId: string; publicKeyOptionsJson: string; expiresAt: number }>>;
  finishPasskeyRegistration(
    ceremonyId: string,
    credentialJson: string,
    name?: string,
  ): Promise<AuthResult<PasskeyInfo>>;
  beginPasskeyAssertion(
    purpose: "login" | "step_up",
    device?: { deviceId?: string; deviceName?: string },
  ): Promise<
    AuthResult<{ ceremonyId: string; publicKeyOptionsJson: string; expiresAt: number }>
  >;
  finishPasskeyAssertion(ceremonyId: string): Promise<AuthResult<PasskeyAssertionOutcome>>;
  listPasskeys(): Promise<AuthResult<PasskeyInfo[]>>;
  deletePasskey(passkeyId: string): Promise<AuthResult<null>>;
  listIdentities(): Promise<AuthResult<LinkedIdentity[]>>;
  unlinkOidcIdentity(providerId: string): Promise<AuthResult<null>>;
  beginOidcLink(
    providerId: string,
  ): Promise<AuthResult<{ startUrl: string; expiresAt: number }>>;
  completeStepUp(proof: StepUpProof): Promise<AuthResult<{ stepUpExpiresAt: number }>>;
  getMfaStatus(): Promise<AuthResult<{ totpEnabled: boolean; recoveryCodesRemaining: number; stepUpExpiresAt: number | null }>>;
  beginTotpEnrollment(): Promise<AuthResult<TotpEnrollment>>;
  confirmTotpEnrollment(ceremonyId: string, code: string): Promise<AuthResult<{ recoveryCodes: string[] }>>;
  disableTotp(method: MfaMethod, code: string): Promise<AuthResult<null>>;
  regenerateRecoveryCodes(method: MfaMethod, code: string): Promise<AuthResult<{ recoveryCodes: string[] }>>;
  logout(): Promise<void>;
  logoutAll(): Promise<AuthResult<null>>;
  listSessions(): Promise<AuthResult<SessionInfo[]>>;
  revokeSession(sessionId: string): Promise<AuthResult<null>>;
  refreshSession(): Promise<AuthResult<{ token: string; expiresAt: number }>>;
  previewOutbox(email?: string): never[];
  previewTotpForCurrent(): { code: string; secondsRemaining: number } | null;
}

export function createRemoteAuthBackend(api: ChatApi = createRemoteChatApi()): RemoteAuthBackend {
  const oidcProviders: OidcProvider[] = [];

  const backend: RemoteAuthBackend = {
    storageKey: "chat.auth.remote.v1",
    ensureDeviceId: readDeviceId,

    registerEmail(input) {
      return run(async () => {
        await api.auth.registerEmail(input);
        rememberPendingEmail(input.email);
        return {};
      });
    },

    loginEmail(email, password, device) {
      return run(async (): Promise<LoginOutcome> => {
        const result = await api.auth.loginEmail({
          email,
          password,
          deviceId: device.deviceId || readDeviceId(),
          deviceName: device.deviceName || "Web",
        });
        if (result.session) {
          setAuthToken(result.session.token);
          return { kind: "session", grant: toGrant(result.session) };
        }
        if (result.mfa) {
          return {
            kind: "mfa",
            challenge: {
              challengeToken: result.mfa.challengeToken,
              expiresAt: parseIsoMs(result.mfa.expiresAt),
              methods: result.mfa.methods,
              email,
            },
          };
        }
        throw new ChatApiError("invalid_request", "Unexpected login response");
      });
    },

    resume(token) {
      void token;
      return run(async () => {
        const user = await api.session.getMe();
        let sessions: SessionInfo[] = [];
        try {
          const listed = await api.session.listSessions();
          sessions = listed.sessions.map(toSessionInfo);
        } catch {
          /* listSessions may be unavailable; synthesize the current session */
        }
        const current = sessions.find((s) => s.current) ?? sessions[0];
        let stepUpExpiresAt = 0;
        try {
          const status = await api.auth.getMfaStatus();
          if (status.stepUpExpiresAt) stepUpExpiresAt = parseIsoMs(status.stepUpExpiresAt);
        } catch {
          /* optional */
        }
        const session: SessionInfo = current ?? {
          id: "current",
          deviceId: readDeviceId(),
          deviceName: "Web",
          userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
          authMethod: "password",
          mfaVerified: false,
          createdAt: Date.now(),
          lastUsedAt: Date.now(),
          expiresAt: Date.now() + 30 * 86400_000,
          current: true,
        };
        return {
          user: toAuthUser(user),
          session,
          authMethod: session.authMethod,
          mfaVerified: session.mfaVerified,
          expiresAt: session.expiresAt,
          stepUpExpiresAt,
        } satisfies AuthMe;
      });
    },

    verifyEmail(token) {
      return run(async () => {
        await api.auth.verifyEmail({ token });
        try {
          const me = await api.session.getMe();
          return toAuthUser(me);
        } catch {
          // VerifyEmail is unauthenticated and returns no session; show the
          // pending registration address on the success panel.
          const email = readPendingEmail();
          const handle = email.split("@")[0] || "member";
          return {
            id: "",
            email,
            handle,
            displayName: handle,
            emailVerified: true,
            createdAt: Date.now(),
          };
        }
      });
    },

    resendVerificationEmail(email) {
      return run(async () => {
        await api.auth.resendVerificationEmail({ email });
        return null;
      });
    },

    requestPasswordReset(email) {
      return run(async () => {
        await api.auth.requestPasswordReset({ email });
        return null;
      });
    },

    resetPassword(token, newPassword) {
      return run(async () => {
        await api.auth.resetPassword({ token, newPassword });
        return null;
      });
    },

    changePassword(currentPassword, newPassword) {
      return run(async () => {
        await api.auth.changePassword({ currentPassword, newPassword });
        return null;
      });
    },

    completeMfa(challengeToken, method, code, device) {
      return run(async () => {
        void device;
        const result = await api.auth.completeMfa({ challengeToken, method, code });
        if (!result.session) {
          throw new ChatApiError("invalid_code", "MFA challenge did not complete");
        }
        setAuthToken(result.session.token);
        return { kind: "session" as const, grant: toGrant(result.session) };
      });
    },

    listOidcProviders() {
      return oidcProviders;
    },

    beginOidcAuth(providerId, intent) {
      void intent;
      return run(async () => {
        // OIDC login is initiated via the backend callback URL. The backend
        // RPC surface is not implemented yet; return a clear error.
        const result = await api.auth.beginOidcLink({ providerId });
        return {
          authorizeUrl: result.startUrl,
          expiresAt: Date.now() + 10 * 60_000,
        };
      });
    },

    exchangeAuthCode(code, _state, device) {
      return run(async (): Promise<AuthOutcome> => {
        const result = await api.auth.exchangeAuthCode({
          code,
          deviceId: device?.deviceId || readDeviceId(),
          deviceName: device?.deviceName || "Web",
        });
        if (result.session) {
          setAuthToken(result.session.token);
          return { kind: "session", grant: toGrant(result.session) };
        }
        throw new ChatApiError("invalid_grant", "Authorization code was not accepted");
      });
    },

    beginPasskeyRegistration(name, device) {
      return run(async () => {
        void device;
        const res = await api.auth.beginPasskeyRegistration({ name });
        return {
          ceremonyId: res.ceremonyId,
          publicKeyOptionsJson: res.publicKeyOptionsJson,
          expiresAt: parseIsoMs(res.expiresAt),
        };
      });
    },

    finishPasskeyRegistration(ceremonyId, credentialJson, name) {
      return run(async () => {
        const res = await api.auth.finishPasskeyRegistration({
          ceremonyId,
          credentialJson,
          name,
        });
        return toPasskeyInfo(res);
      });
    },

    beginPasskeyAssertion(purpose, device) {
      return run(async () => {
        const res = await api.auth.beginPasskeyAssertion({
          purpose,
          deviceId: device?.deviceId || readDeviceId(),
          deviceName: device?.deviceName || "Web",
        });
        return {
          ceremonyId: res.ceremonyId,
          publicKeyOptionsJson: res.publicKeyOptionsJson,
          expiresAt: parseIsoMs(res.expiresAt),
        };
      });
    },

    finishPasskeyAssertion(ceremonyId) {
      return run(async (): Promise<PasskeyAssertionOutcome> => {
        // No credential payload is available without WebAuthn navigator glue;
        // backend RPCs are not implemented yet.
        const res = await api.auth.finishPasskeyAssertion({
          ceremonyId,
          credentialJson: "",
        });
        if (res.auth?.session) {
          setAuthToken(res.auth.session.token);
          return { kind: "session", grant: toGrant(res.auth.session) };
        }
        if (res.stepUp?.stepUpExpiresAt) {
          return { kind: "step_up", stepUpExpiresAt: parseIsoMs(res.stepUp.stepUpExpiresAt) };
        }
        throw new ChatApiError("invalid_ceremony", "Passkey assertion did not complete");
      });
    },

    listPasskeys() {
      return run(async () => {
        const res = await api.auth.listPasskeys();
        return res.passkeys.map(toPasskeyInfo);
      });
    },

    deletePasskey(passkeyId) {
      return run(async () => {
        await api.auth.deletePasskey({ passkeyId });
        return null;
      });
    },

    listIdentities() {
      return run(async () => {
        const res = await api.auth.listIdentities();
        return res.identities.map((i) => ({
          provider: i.provider,
          displayName: i.provider,
          email: i.email ?? "",
          emailVerified: i.emailVerified,
          createdAt: parseIsoMs(i.createdAt),
        }));
      });
    },

    unlinkOidcIdentity(providerId) {
      return run(async () => {
        await api.auth.unlinkOidcIdentity({ providerId });
        return null;
      });
    },

    beginOidcLink(providerId) {
      return run(async () => {
        const res = await api.auth.beginOidcLink({ providerId });
        return { startUrl: res.startUrl, expiresAt: Date.now() + 10 * 60_000 };
      });
    },

    completeStepUp(proof) {
      return run(async () => {
        let result;
        if (proof.method === "password") {
          result = await api.auth.stepUp({
            proof: { kind: "password", password: proof.code ?? "" },
          });
        } else if (proof.method === "totp") {
          result = await api.auth.stepUp({
            proof: { kind: "totp", code: proof.code ?? "" },
          });
        } else {
          result = await api.auth.stepUp({
            proof: { kind: "recovery_code", code: proof.code ?? "" },
          });
        }
        return { stepUpExpiresAt: parseIsoMs(result.stepUpExpiresAt) };
      });
    },

    getMfaStatus() {
      return run(async () => {
        const res = await api.auth.getMfaStatus();
        return {
          totpEnabled: res.totpEnabled,
          recoveryCodesRemaining: res.recoveryCodesRemaining,
          stepUpExpiresAt: res.stepUpExpiresAt ? parseIsoMs(res.stepUpExpiresAt) : null,
        };
      });
    },

    beginTotpEnrollment() {
      return run(async () => {
        const res = await api.auth.beginTotpEnrollment();
        return {
          ceremonyId: res.ceremonyId,
          otpauthUri: res.otpauthUri,
          secretBase32: res.secretBase32,
          expiresAt: parseIsoMs(res.expiresAt),
        };
      });
    },

    confirmTotpEnrollment(ceremonyId, code) {
      return run(async () => {
        const res = await api.auth.confirmTotpEnrollment({ ceremonyId, code });
        return { recoveryCodes: res.recoveryCodes };
      });
    },

    disableTotp(method, code) {
      return run(async () => {
        await api.auth.disableTotp({ method, code });
        return null;
      });
    },

    regenerateRecoveryCodes(method, code) {
      return run(async () => {
        const res = await api.auth.regenerateRecoveryCodes({ method, code });
        return { recoveryCodes: res.recoveryCodes };
      });
    },

    async logout() {
      try {
        await api.session.logout();
      } catch {
        /* clear local session regardless */
      }
      setAuthToken(null);
    },

    logoutAll() {
      return run(async () => {
        await api.session.logoutAll();
        setAuthToken(null);
        return null;
      });
    },

    listSessions() {
      return run(async () => {
        const res = await api.session.listSessions();
        return res.sessions.map(toSessionInfo);
      });
    },

    revokeSession(sessionId) {
      return run(async () => {
        await api.session.revokeSession({ sessionId });
        return null;
      });
    },

    refreshSession() {
      return run(async () => {
        const res = await api.session.refreshSession();
        setAuthToken(res.token);
        return { token: res.token, expiresAt: parseIsoMs(res.expiresAt) };
      });
    },

    previewOutbox() {
      return [];
    },

    previewTotpForCurrent() {
      return null;
    },
  };
  return backend;
}

export interface RemoteAuthController {
  readonly backend: RemoteAuthBackend;
  getSnapshot(): AuthSnapshot;
  subscribe(listener: (snapshot: AuthSnapshot) => void): () => void;
  hydrate(): void;
  reloadFromStorage(): void;
  getDevice(): { deviceId: string; deviceName: string };
  register(input: {
    email: string;
    password: string;
    handle: string;
    displayName: string;
  }): Promise<AuthResult<{ fieldErrors?: FieldError[] }>>;
  login(email: string, password: string): Promise<AuthResult<LoginOutcome>>;
  completeMfa(
    challengeToken: string,
    method: MfaMethod,
    code: string,
  ): Promise<AuthResult<{ kind: "session"; grant: SessionGrant }>>;
  beginOidcAuth(
    providerId: string,
    intent: OidcIntent,
  ): Promise<AuthResult<{ authorizeUrl: string; expiresAt: number }>>;
  loginWithPasskey(): Promise<AuthResult<PasskeyAssertionOutcome>>;
  verifyEmail(token: string): Promise<AuthResult<AuthUser>>;
  resendVerificationEmail(email: string): Promise<AuthResult<null>>;
  requestPasswordReset(email: string): Promise<AuthResult<null>>;
  resetPassword(token: string, newPassword: string): Promise<AuthResult<null>>;
  logout(): void;
  logoutAll(): Promise<AuthResult<null>>;
  getSecurityOverview(): Promise<AuthResult<SecurityOverview>>;
  changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<AuthResult<null>>;
  beginTotpEnrollment(): Promise<AuthResult<TotpEnrollment>>;
  confirmTotpEnrollment(
    ceremonyId: string,
    code: string,
  ): Promise<AuthResult<{ recoveryCodes: string[] }>>;
  disableTotp(method: MfaMethod, code: string): Promise<AuthResult<null>>;
  regenerateRecoveryCodes(
    method: MfaMethod,
    code: string,
  ): Promise<AuthResult<{ recoveryCodes: string[] }>>;
  addPasskey(name: string): Promise<AuthResult<PasskeyInfo>>;
  removePasskey(passkeyId: string): Promise<AuthResult<null>>;
  stepUp(proof: StepUpProof): Promise<AuthResult<{ stepUpExpiresAt: number }>>;
  stepUpWithPasskey(): Promise<AuthResult<{ stepUpExpiresAt: number }>>;
  revokeSession(sessionId: string): Promise<AuthResult<null>>;
  linkOidc(
    providerId: string,
  ): Promise<AuthResult<{ startUrl: string; expiresAt: number }>>;
  unlinkOidc(providerId: string): Promise<AuthResult<null>>;
  exchangeOidcCallback(code: string, state: string): Promise<AuthResult<AuthOutcome>>;
  refreshSession(): Promise<AuthResult<null>>;
}

export function createRemoteAuthController(
  options: { api?: ChatApi } = {},
): RemoteAuthController {
  const backend = createRemoteAuthBackend(options.api ?? createRemoteChatApi());
  const listeners = new Set<(snapshot: AuthSnapshot) => void>();
  let snapshot: AuthSnapshot = INITIAL_AUTH_SNAPSHOT;
  let hydrated = false;

  function emit(next: AuthSnapshot): void {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
  }

  function setAnonymous(): void {
    setAuthToken(null);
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
        expiresAt: me.session.expiresAt,
        user: me.user,
        authMethod: me.session.authMethod,
        mfaVerified: me.session.mfaVerified,
        emailVerified: me.user.emailVerified,
        stepUpExpiresAt: me.stepUpExpiresAt || 0,
      },
      stepUpExpiresAt: me.stepUpExpiresAt || null,
    };
  }

  function acceptGrant(grant: SessionGrant): void {
    setAuthToken(grant.token);
    emit(snapshotFromGrant(grant));
  }

  function settle<T>(result: AuthResult<T>): AuthResult<T> {
    if (!result.ok && SESSION_ENDING.has(result.error.reason)) setAnonymous();
    return result;
  }

  function touch(): void {
    if (snapshot.status !== "authenticated") return;
    emit({ ...snapshot });
  }

  const userAgent = () => (typeof navigator !== "undefined" ? navigator.userAgent : "");

  function getDevice(): { deviceId: string; deviceName: string } {
    return {
      deviceId: backend.ensureDeviceId(),
      deviceName: deviceLabelFromUserAgent(userAgent()),
    };
  }

  async function loadSession(): Promise<void> {
    const token = getAuthToken();
    if (!token) {
      emit(ANONYMOUS);
      return;
    }
    const result = await backend.resume(token);
    if (result.ok) {
      emit(snapshotFromMe(result.value));
    } else if (SESSION_ENDING.has(result.error.reason)) {
      setAnonymous();
    } else {
      // Network failure: keep token, report unauthenticated for now.
      emit(ANONYMOUS);
    }
  }

  const controller: RemoteAuthController = {
    backend,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hydrate() {
      if (hydrated) return;
      hydrated = true;
      backend.ensureDeviceId();
      void loadSession();
    },
    reloadFromStorage() {
      hydrated = true;
      void loadSession();
    },
    getDevice,

    register(input) {
      return backend.registerEmail(input);
    },

    async login(email, password) {
      const result = await backend.loginEmail(email, password, getDevice());
      if (result.ok && result.value.kind === "session") acceptGrant(result.value.grant);
      return settle(result);
    },

    async completeMfa(challengeToken, method, code) {
      const result = await backend.completeMfa(challengeToken, method, code, getDevice());
      if (result.ok) acceptGrant(result.value.grant);
      return settle(result);
    },

    async beginOidcAuth(providerId, intent) {
      if (intent === "login") {
        return backend.beginOidcAuth(providerId, "login");
      }
      const result = await backend.beginOidcLink(providerId);
      if (!result.ok) return settle(result);
      return {
        ok: true,
        value: { authorizeUrl: result.value.startUrl, expiresAt: result.value.expiresAt },
      };
    },

    async loginWithPasskey() {
      const begin = await backend.beginPasskeyAssertion("login", getDevice());
      if (!begin.ok) return settle(begin);
      const finish = await backend.finishPasskeyAssertion(begin.value.ceremonyId);
      if (finish.ok && finish.value.kind === "session") acceptGrant(finish.value.grant);
      return settle(finish);
    },

    verifyEmail(token) {
      return backend.verifyEmail(token) as Promise<AuthResult<AuthUser>>;
    },

    resendVerificationEmail(email) {
      return backend.resendVerificationEmail(email);
    },

    requestPasswordReset(email) {
      return backend.requestPasswordReset(email);
    },

    resetPassword(token, newPassword) {
      return backend.resetPassword(token, newPassword);
    },

    logout() {
      setAnonymous();
      void backend.logout();
    },

    async logoutAll() {
      const result = await backend.logoutAll();
      if (result.ok) setAnonymous();
      return settle(result);
    },

    async getSecurityOverview(): Promise<AuthResult<SecurityOverview>> {
      if (snapshot.status !== "authenticated" || !snapshot.user) {
        return { ok: false, error: { reason: "unauthenticated" } };
      }
      const user = snapshot.user;
      const sessionsResult = await backend.listSessions();
      if (!sessionsResult.ok) {
        const settled = settle(sessionsResult);
        return settled.ok ? { ok: false, error: { reason: "unauthenticated" } } : settled;
      }
      const [statusResult, passkeysResult, identitiesResult] = await Promise.all([
        backend.getMfaStatus(),
        backend.listPasskeys(),
        backend.listIdentities(),
      ]);
      const mfa = statusResult.ok
        ? {
            totpEnabled: statusResult.value.totpEnabled,
            recoveryCodesRemaining: statusResult.value.recoveryCodesRemaining,
            stepUpExpiresAt: statusResult.value.stepUpExpiresAt,
          }
        : { totpEnabled: false, recoveryCodesRemaining: 0, stepUpExpiresAt: null };
      const passkeys = passkeysResult.ok ? passkeysResult.value : [];
      const identities = identitiesResult.ok ? identitiesResult.value : [];
      const current = sessionsResult.value.find((s) => s.current);
      return {
        ok: true,
        value: {
          user,
          hasPassword: true,
          mfa,
          passkeys,
          sessions: sessionsResult.value,
          identities,
          providers: backend.listOidcProviders(),
          stepUpExpiresAt: current ? mfa.stepUpExpiresAt : null,
        },
      };
    },

    async changePassword(currentPassword, newPassword) {
      return backend.changePassword(currentPassword, newPassword);
    },

    async beginTotpEnrollment() {
      const result = await backend.beginTotpEnrollment();
      if (result.ok) return { ok: true, value: result.value };
      return result as AuthResult<TotpEnrollment>;
    },

    async confirmTotpEnrollment(ceremonyId, code) {
      const result = await backend.confirmTotpEnrollment(ceremonyId, code);
      if (result.ok) touch();
      return result;
    },

    async disableTotp(method, code) {
      const result = await backend.disableTotp(method, code);
      if (result.ok) touch();
      return result;
    },

    async regenerateRecoveryCodes(method, code) {
      const result = await backend.regenerateRecoveryCodes(method, code);
      if (result.ok) touch();
      return result;
    },

    async addPasskey(name) {
      const begin = await backend.beginPasskeyRegistration(name, getDevice());
      if (!begin.ok) return begin;
      // Requires WebAuthn navigator.credentials.create glue; backend RPCs are
      // not implemented yet.
      return { ok: false, error: { reason: "invalid_request" } };
    },

    async removePasskey(passkeyId) {
      const result = await backend.deletePasskey(passkeyId);
      if (result.ok) touch();
      return result;
    },

    async stepUp(proof) {
      const result = await backend.completeStepUp(proof);
      if (!result.ok) return settle(result);
      const expiresAt = result.value.stepUpExpiresAt;
      if (snapshot.status === "authenticated" && snapshot.session) {
        emit({
          ...snapshot,
          stepUpExpiresAt: expiresAt,
          session: { ...snapshot.session, stepUpExpiresAt: expiresAt },
        });
      }
      return { ok: true, value: { stepUpExpiresAt: expiresAt } };
    },

    async stepUpWithPasskey() {
      const begin = await backend.beginPasskeyAssertion("step_up");
      if (!begin.ok) return begin;
      const finish = await backend.finishPasskeyAssertion(begin.value.ceremonyId);
      if (!finish.ok) return settle(finish);
      if (finish.value.kind !== "step_up") {
        return { ok: false, error: { reason: "invalid_ceremony" } };
      }
      const expiresAt = finish.value.stepUpExpiresAt;
      if (snapshot.status === "authenticated" && snapshot.session) {
        emit({
          ...snapshot,
          stepUpExpiresAt: expiresAt,
          session: { ...snapshot.session, stepUpExpiresAt: expiresAt },
        });
      }
      return { ok: true, value: { stepUpExpiresAt: expiresAt } };
    },

    async revokeSession(sessionId) {
      const result = await backend.revokeSession(sessionId);
      if (result.ok) {
        const currentId = snapshot.session?.sessionId;
        if (currentId && currentId === sessionId) {
          setAnonymous();
        } else {
          touch();
        }
      }
      return settle(result);
    },

    async linkOidc(providerId) {
      const result = await backend.beginOidcLink(providerId);
      if (result.ok) touch();
      return result.ok
        ? {
            ok: true,
            value: { startUrl: result.value.startUrl, expiresAt: result.value.expiresAt },
          }
        : settle(result);
    },

    async unlinkOidc(providerId) {
      const result = await backend.unlinkOidcIdentity(providerId);
      if (result.ok) touch();
      return result;
    },

    async exchangeOidcCallback(code, state) {
      const result = await backend.exchangeAuthCode(code, state, getDevice());
      if (result.ok && result.value.kind === "session") acceptGrant(result.value.grant);
      return settle(result);
    },

    async refreshSession() {
      const result = await backend.refreshSession();
      if (result.ok) {
        setAuthToken(result.value.token);
        touch();
        return { ok: true, value: null };
      }
      return settle(result);
    },
  };
  void (0 as unknown as PendingSecurityAction);
  return controller;
}

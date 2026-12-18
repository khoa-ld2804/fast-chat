/* Self-contained mock auth backend for the offline preview.
 *
 * Pure TypeScript (no Qwik, no network, no WebCrypto): persisted as one JSON
 * document under `chat.auth.v1` and injected with a clock + random source so
 * the same logic runs in the browser and in Node tests. Behavior mirrors the
 * AuthService/SessionService contract in proto/chat/v1 and docs/12, including
 * generic registration/reset responses, TOTP replay rejection, recovery code
 * consumption, passkey limits, step-up freshness, session caps, and envelope
 * expiry. Real transport will replace this adapter via `data/auth/qwik`.
 */

import {
  formatRecoveryCode,
  canonicalRecoveryCode,
  base32Encode,
  base32Decode,
} from "../../core/auth/base32.ts";
import {
  AUTH_CODE_TTL_MS,
  DEVICE_ID_MAX,
  EMAIL_TOKEN_TTL_MS,
  LOGIN_FAILURE_WINDOW_MS,
  MAX_MFA_ATTEMPTS,
  MAX_PASSKEYS,
  MAX_SESSIONS,
  MFA_CHALLENGE_TTL_MS,
  PASSKEY_NAME_MAX,
  PASSWORD_MAX_BYTES,
  RECOVERY_CODE_COUNT,
  RESET_TOKEN_TTL_MS,
  SESSION_TTL_MS,
  STEP_UP_WINDOW_MS,
  TOTP_ENROLLMENT_TTL_MS,
} from "../../core/auth/constants.ts";
import {
  loginFailureDelayMs,
  makeDeviceId,
  remainingAuthMethodCount,
  validateRegistration,
  type FieldError,
} from "../../core/auth/flows.ts";
import {
  base64UrlEncode,
  bytesToHex,
  randomBytes,
  randomToken,
  sha256,
  sha256Hex,
  timingSafeEqualHex,
  utf8Bytes,
} from "../../core/auth/hash.ts";
import { buildOtpauthUri, totpCode, verifyTotp } from "../../core/auth/totp.ts";
import type {
  AuthError,
  AuthErrorReason,
  AuthMe,
  AuthMethod,
  AuthOutcome,
  AuthResult,
  AuthUser,
  LinkedIdentity,
  LinkedOutcome,
  LoginOutcome,
  MfaChallenge,
  MfaMethod,
  MfaStatus,
  OidcIntent,
  OidcProvider,
  PasskeyAssertionOutcome,
  PasskeyInfo,
  PreviewMail,
  RegistrationInput,
  SecurityOverview,
  SessionGrant,
  SessionInfo,
  SessionOutcome,
  StepUpProof,
  TotpEnrollment,
} from "../../core/auth/types.ts";
import {
  normalizeDisplayName,
  normalizeEmail,
  suggestHandle,
  validateEmail,
  validatePasskeyName,
  validatePassword,
} from "../../core/auth/validation.ts";

export const AUTH_STORAGE_KEY = "chat.auth.v1";
const SCHEMA_VERSION = 1;
const PASSWORD_ROUNDS = 24;
const PASSWORD_SALT_BYTES = 16;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MockAuthEnv {
  now?: () => number;
  randomBytes?: (length: number) => Uint8Array;
  /** User agent captured when a session or device is created. */
  getUserAgent?: () => string;
  /**
   * Browser preview: seed the verified demo account (alex@example.com /
   * demo-password) matching the mock API backend so sign-in works out of the
   * box. Tests keep this off to assert empty-state behavior.
   */
  seedDemo?: boolean;
}

export const DEMO_AUTH_EMAIL = "alex@example.com";
export const DEMO_AUTH_PASSWORD = "demo-password";

/* ----------------------------- stored shapes ---------------------------- */

interface StoredUser extends AuthUser {
  passwordHash: string | null;
  passwordSalt: string | null;
}

interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  deviceId: string;
  deviceName: string;
  userAgent: string;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
  stepUpAt: number;
  revokedAt: number | null;
}

type CeremonyKind =
  | "passkey_register"
  | "passkey_login"
  | "passkey_step_up"
  | "totp_enroll";

interface StoredCeremony {
  id: string;
  kind: CeremonyKind;
  challenge: string;
  userId: string | null;
  sessionId: string | null;
  passkeyId?: string;
  secretBase32?: string;
  deviceId?: string;
  deviceName?: string;
  attempts: number;
  expiresAt: number;
}

interface StoredToken {
  hash: string;
  userId: string;
  purpose: "verify_email" | "reset_password";
  expiresAt: number;
  usedAt: number | null;
}

interface StoredTotp {
  secretBase32: string;
  enabledAt: number;
  lastUsedStep: number | null;
}

interface StoredRecoveryCode {
  codeHash: string;
  usedAt: number | null;
}

interface StoredPasskey extends PasskeyInfo {
  userId: string;
  credentialIdHash: string;
}

interface StoredIdentity extends LinkedIdentity {
  userId: string;
}

interface StoredChallenge {
  tokenHash: string;
  userId: string;
  email: string;
  authMethod: AuthMethod;
  methods: MfaMethod[];
  expiresAt: number;
  attempts: number;
}

interface StoredAuthCode {
  codeHash: string;
  userId: string | null;
  providerId: string;
  intent: OidcIntent;
  expiresAt: number;
  usedAt: number | null;
}

interface StoredOidcState {
  state: string;
  providerId: string;
  intent: OidcIntent;
  userId: string | null;
  expiresAt: number;
}

interface StoredLoginFailure {
  emailHash: string;
  count: number;
  firstAt: number;
  lastAttemptAt: number;
}

type StoredMail = PreviewMail;

interface MockAuthState {
  v: number;
  deviceId: string;
  users: StoredUser[];
  sessions: StoredSession[];
  activeTokenHash: string | null;
  ceremonies: StoredCeremony[];
  tokens: StoredToken[];
  totp: Record<string, StoredTotp>;
  recoveryCodes: Record<string, StoredRecoveryCode[]>;
  passkeys: StoredPasskey[];
  identities: StoredIdentity[];
  challenges: StoredChallenge[];
  authCodes: StoredAuthCode[];
  oidcStates: StoredOidcState[];
  loginFailures: StoredLoginFailure[];
  outbox: StoredMail[];
}

export const MOCK_OIDC_PROVIDERS: readonly OidcProvider[] = [
  { id: "northstar", displayName: "Northstar SSO" },
  { id: "campus", displayName: "Campus ID" },
];

const OIDC_IDENTITY_DOMAIN = "sso.fast.chat";

function emptyState(): MockAuthState {
  return {
    v: SCHEMA_VERSION,
    deviceId: "",
    users: [],
    sessions: [],
    activeTokenHash: null,
    ceremonies: [],
    tokens: [],
    totp: {},
    recoveryCodes: {},
    passkeys: [],
    identities: [],
    challenges: [],
    authCodes: [],
    oidcStates: [],
    loginFailures: [],
    outbox: [],
  };
}

/* ------------------------------- helpers -------------------------------- */

function ok<T>(value: T): AuthResult<T> {
  return { ok: true, value };
}

function fail<T>(
  reason: AuthErrorReason,
  extra?: Omit<AuthError, "reason">,
): AuthResult<T> {
  return { ok: false, error: { reason, ...extra } };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function publicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    handle: user.handle,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
  };
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** Preview-only password stretching; the real core uses Argon2id. */
function hashPassword(password: string, saltHex: string): string {
  const salt = utf8Bytes(saltHex);
  let digest = sha256(concatBytes(salt, utf8Bytes(password)));
  for (let i = 1; i < PASSWORD_ROUNDS; i++)
    digest = sha256(concatBytes(salt, digest));
  return bytesToHex(digest);
}

function makeSalt(random: (length: number) => Uint8Array): string {
  return bytesToHex(random(PASSWORD_SALT_BYTES));
}

function newId(
  prefix: string,
  random: (length: number) => Uint8Array,
  bytes = 12,
): string {
  return prefix + base64UrlEncode(random(bytes));
}

function validDeviceId(deviceId: string | undefined): string | null {
  if (!deviceId) return null;
  const value = deviceId.trim();
  if (
    value.length < 1 ||
    value.length >= DEVICE_ID_MAX ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  )
    return null;
  return value;
}

function sanitizeDeviceName(name: string | undefined, fallback = ""): string {
  if (!name) return fallback;
  let clean = "";
  for (const char of name.trim()) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 32 && code !== 127) clean += char;
  }
  return Array.from(clean).slice(0, 64).join("") || fallback;
}

function sanitizeUserAgent(userAgent: string | undefined): string {
  if (!userAgent) return "";
  return userAgent.slice(0, 256);
}

/* ------------------------------ public API ------------------------------ */

export interface MockAuthBackend {
  storageKey: string;
  ensureDeviceId(): string;
  registerEmail(
    input: RegistrationInput,
  ): AuthResult<{ fieldErrors?: FieldError[] }>;
  loginEmail(
    email: string,
    password: string,
    device: { deviceId?: string; deviceName?: string },
  ): AuthResult<LoginOutcome>;
  resume(token: string): AuthResult<AuthMe>;
  verifyEmail(token: string): AuthResult<AuthUser>;
  resendVerificationEmail(email: string): AuthResult<null>;
  requestPasswordReset(email: string): AuthResult<null>;
  resetPassword(token: string, newPassword: string): AuthResult<null>;
  changePassword(
    currentPassword: string,
    newPassword: string,
  ): AuthResult<null>;
  completeMfa(
    challengeToken: string,
    method: MfaMethod,
    code: string,
    device: { deviceId?: string; deviceName?: string },
  ): AuthResult<SessionOutcome>;
  listOidcProviders(): OidcProvider[];
  beginOidcAuth(
    providerId: string,
    intent: OidcIntent,
  ): AuthResult<{ authorizeUrl: string; expiresAt: number }>;
  exchangeAuthCode(
    code: string,
    state: string,
    device: { deviceId?: string; deviceName?: string } | null,
  ): AuthResult<AuthOutcome>;
  beginOidcLink(
    providerId: string,
  ): AuthResult<{ startUrl: string; expiresAt: number }>;
  unlinkOidcIdentity(providerId: string): AuthResult<null>;
  listIdentities(): AuthResult<LinkedIdentity[]>;
  beginPasskeyAssertion(
    purpose: "login" | "step_up",
    device?: { deviceId?: string; deviceName?: string },
  ): AuthResult<{ ceremonyId: string; challenge: string; expiresAt: number }>;
  finishPasskeyAssertion(
    ceremonyId: string,
  ): AuthResult<PasskeyAssertionOutcome>;
  listPasskeys(): AuthResult<PasskeyInfo[]>;
  beginPasskeyRegistration(): AuthResult<{
    ceremonyId: string;
    challenge: string;
    expiresAt: number;
  }>;
  finishPasskeyRegistration(
    ceremonyId: string,
    name?: string,
  ): AuthResult<PasskeyInfo>;
  deletePasskey(passkeyId: string): AuthResult<null>;
  getMfaStatus(): AuthResult<MfaStatus>;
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
  stepUp(proof: StepUpProof): AuthResult<{ stepUpExpiresAt: number }>;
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

export function createMockAuthBackend(
  storage: StorageLike,
  env: MockAuthEnv = {},
): MockAuthBackend {
  const now = env.now ?? (() => Date.now());
  const random = env.randomBytes ?? randomBytes;
  const getUserAgent = env.getUserAgent ?? (() => "");
  const storageKey = AUTH_STORAGE_KEY;

  function seedDemoUser(state: MockAuthState, at: number): MockAuthState {
    if (!env.seedDemo) return state;
    if (state.users.some((user) => user.email === DEMO_AUTH_EMAIL)) return state;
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
      return seedDemoUser({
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
      }, now());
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

  interface AuthContext {
    state: MockAuthState;
    session: StoredSession;
    user: StoredUser;
    at: number;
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

  function issueChallenge(
    state: MockAuthState,
    user: StoredUser,
    authMethod: AuthMethod,
    at: number,
  ): MfaChallenge {
    const token = randomToken("ctm_", 24);
    const challenge: MfaChallenge = {
      challengeToken: token,
      expiresAt: at + MFA_CHALLENGE_TTL_MS,
      methods: userHasRecoveryCodes(state, user.id)
        ? ["totp", "recovery_code"]
        : ["totp"],
      email: user.email,
    };
    state.challenges = state.challenges.filter((entry) => entry.expiresAt > at);
    state.challenges.push({
      tokenHash: sha256Hex(token),
      userId: user.id,
      email: user.email,
      authMethod,
      methods: challenge.methods,
      expiresAt: challenge.expiresAt,
      attempts: 0,
    });
    return challenge;
  }

  function userHasRecoveryCodes(state: MockAuthState, userId: string): boolean {
    const codes = state.recoveryCodes[userId] ?? [];
    return codes.some((code) => code.usedAt === null);
  }

  function verifySecondFactor(
    state: MockAuthState,
    user: StoredUser,
    method: MfaMethod,
    code: string,
    at: number,
  ): AuthResult<null> {
    if (method === "totp") {
      const totp = state.totp[user.id];
      if (!totp) return fail("invalid_code");
      const verification = verifyTotp(
        totp.secretBase32,
        code,
        at,
        totp.lastUsedStep,
      );
      if (!verification.ok || verification.step === null)
        return fail("invalid_code");
      totp.lastUsedStep = verification.step;
      return ok(null);
    }
    if (method === "recovery_code") {
      const canonical = canonicalRecoveryCode(code);
      if (!canonical) return fail("invalid_code");
      const hash = sha256Hex(canonical);
      const codes = state.recoveryCodes[user.id] ?? [];
      const match = codes.find(
        (entry) =>
          entry.usedAt === null && timingSafeEqualHex(entry.codeHash, hash),
      );
      if (!match) return fail("invalid_code");
      match.usedAt = at;
      return ok(null);
    }
    return fail("invalid_code");
  }

  function generateRecoveryCodes(
    state: MockAuthState,
    userId: string,
  ): string[] {
    const codes: string[] = [];
    const stored: StoredRecoveryCode[] = [];
    for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
      const formatted = formatRecoveryCode(random(16));
      const canonical = canonicalRecoveryCode(formatted);
      if (!canonical) continue;
      codes.push(canonical);
      stored.push({ codeHash: sha256Hex(canonical), usedAt: null });
    }
    state.recoveryCodes[userId] = stored;
    return codes;
  }

  function mfaStatusFor(
    state: MockAuthState,
    session: StoredSession,
    userId: string,
  ): MfaStatus {
    return {
      totpEnabled: Boolean(state.totp[userId]),
      recoveryCodesRemaining: (state.recoveryCodes[userId] ?? []).filter(
        (entry) => entry.usedAt === null,
      ).length,
      stepUpExpiresAt: session.stepUpAt + STEP_UP_WINDOW_MS,
    };
  }

  function providerById(providerId: string): OidcProvider | undefined {
    return MOCK_OIDC_PROVIDERS.find((provider) => provider.id === providerId);
  }

  /* ---------------------------- backend methods ------------------------- */

  const backend: MockAuthBackend = {
    storageKey,

    ensureDeviceId() {
      const state = load();
      if (!validDeviceId(state.deviceId)) {
        state.deviceId = makeDeviceId(random);
        save(state);
      }
      return state.deviceId;
    },

    registerEmail(input) {
      const at = now();
      const state = load();
      const validation = validateRegistration(input);
      if (!validation.ok) {
        save(state);
        return fail(validation.first.reason, { attemptsRemaining: undefined });
      }
      const data = validation.value;
      // Email and handle uniqueness are deliberately not disclosed (docs/12 §3.1).
      const emailTaken = state.users.some(
        (user) => user.email === data.email || user.handle === data.handle,
      );
      if (emailTaken) {
        save(state);
        return ok({});
      }
      const user: StoredUser = {
        id: newId("usr_", random, 16),
        email: data.email,
        handle: data.handle,
        displayName: data.displayName,
        emailVerified: false,
        createdAt: at,
        passwordHash: "",
        passwordSalt: "",
      };
      const salt = makeSalt(random);
      user.passwordSalt = salt;
      user.passwordHash = hashPassword(data.password, salt);
      state.users.push(user);

      const token = randomToken("ctv1_", 32);
      issueEmailToken(
        state,
        user.id,
        "verify_email",
        token,
        EMAIL_TOKEN_TTL_MS,
        at,
      );
      queueMail(
        state,
        {
          kind: "verify_email",
          to: user.email,
          subject: "Verify your email for Fast Chat",
          link: `/verify-email/#token=${token}`,
          expiresAt: at + EMAIL_TOKEN_TTL_MS,
        },
        at,
      );
      save(state);
      return ok({});
    },

    loginEmail(emailInput, password, device) {
      const at = now();
      const state = load();
      const email = normalizeEmail(emailInput);
      const emailCheck = validateEmail(emailInput);
      if (
        !emailCheck.ok ||
        utf8Bytes(password).byteLength > PASSWORD_MAX_BYTES
      ) {
        save(state);
        return fail("invalid_credentials");
      }
      const user = findUserByEmail(state, email);
      const emailHash = sha256Hex(email);
      state.loginFailures = state.loginFailures.filter(
        (entry) => at - entry.firstAt < LOGIN_FAILURE_WINDOW_MS,
      );
      const failure = state.loginFailures.find(
        (entry) => entry.emailHash === emailHash,
      );
      const failures = failure?.count ?? 0;
      const delay = loginFailureDelayMs(failures);
      if (failure && delay > 0) {
        const readyAt = (failure.lastAttemptAt || failure.firstAt) + delay;
        if (at < readyAt) {
          save(state);
          return fail("rate_limited", { retryAfterMs: readyAt - at });
        }
      }

      const passwordOk =
        user !== undefined &&
        user.passwordHash !== null &&
        user.passwordSalt !== null &&
        timingSafeEqualHex(
          user.passwordHash,
          hashPassword(password, user.passwordSalt),
        );
      if (!user || !passwordOk) {
        if (failure) {
          failure.count += 1;
          failure.lastAttemptAt = at;
        } else {
          state.loginFailures.push({
            emailHash,
            count: 1,
            firstAt: at,
            lastAttemptAt: at,
          });
        }
        save(state);
        return fail("invalid_credentials");
      }
      if (!user.emailVerified) {
        save(state);
        return fail("email_not_verified");
      }

      // Clear failures on successful proof.
      state.loginFailures = state.loginFailures.filter(
        (entry) => entry.emailHash !== emailHash,
      );
      if (state.totp[user.id]) {
        const challenge = issueChallenge(state, user, "password", at);
        save(state);
        return ok({ kind: "mfa", challenge });
      }
      const issued = issueSession(state, user, "password", false, device, at);
      const grant = toGrant(state, issued.session, issued.rawToken, user);
      save(state);
      return ok({ kind: "session", grant });
    },

    resume(token) {
      const at = now();
      const state = load();
      if (!token) {
        save(state);
        return fail("unauthenticated");
      }
      const hash = sha256Hex(token);
      const session = state.sessions.find((entry) =>
        timingSafeEqualHex(entry.tokenHash, hash),
      );
      if (!session) {
        state.activeTokenHash = null;
        save(state);
        return fail("unauthenticated");
      }
      if (session.revokedAt !== null) {
        state.activeTokenHash = null;
        save(state);
        return fail("session_revoked");
      }
      if (session.expiresAt <= at) {
        state.activeTokenHash = null;
        save(state);
        return fail("session_expired");
      }
      const user = findUser(state, session.userId);
      if (!user) {
        state.activeTokenHash = null;
        save(state);
        return fail("unauthenticated");
      }
      state.activeTokenHash = hash;
      session.lastUsedAt = at;
      const me: AuthMe = {
        user: publicUser(user),
        session: sessionInfo(state, session),
        authMethod: session.authMethod,
        mfaVerified: session.mfaVerified,
        expiresAt: session.expiresAt,
        stepUpExpiresAt: session.stepUpAt + STEP_UP_WINDOW_MS,
      };
      save(state);
      return ok(me);
    },

    verifyEmail(token) {
      const at = now();
      const state = load();
      const tokenRecord = findEmailToken(state, token, "verify_email", at);
      if (!tokenRecord) {
        save(state);
        return fail("invalid_token");
      }
      const user = findUser(state, tokenRecord.userId);
      if (!user) {
        save(state);
        return fail("invalid_token");
      }
      tokenRecord.usedAt = at;
      user.emailVerified = true;
      save(state);
      return ok(publicUser(user));
    },

    resendVerificationEmail(emailInput) {
      const at = now();
      const state = load();
      const email = normalizeEmail(emailInput);
      if (!validateEmail(emailInput).ok) {
        save(state);
        return fail("invalid_email");
      }
      const user = findUserByEmail(state, email);
      if (user && !user.emailVerified) {
        const token = randomToken("ctv1_", 32);
        issueEmailToken(
          state,
          user.id,
          "verify_email",
          token,
          EMAIL_TOKEN_TTL_MS,
          at,
        );
        queueMail(
          state,
          {
            kind: "verify_email",
            to: user.email,
            subject: "Verify your email for Fast Chat",
            link: `/verify-email/#token=${token}`,
            expiresAt: at + EMAIL_TOKEN_TTL_MS,
          },
          at,
        );
      }
      save(state);
      return ok(null);
    },

    requestPasswordReset(emailInput) {
      const at = now();
      const state = load();
      const email = normalizeEmail(emailInput);
      if (!validateEmail(emailInput).ok) {
        save(state);
        return fail("invalid_email");
      }
      const user = findUserByEmail(state, email);
      if (user && user.passwordHash !== null) {
        const token = randomToken("ctp1_", 32);
        issueEmailToken(
          state,
          user.id,
          "reset_password",
          token,
          RESET_TOKEN_TTL_MS,
          at,
        );
        queueMail(
          state,
          {
            kind: "reset_password",
            to: user.email,
            subject: "Reset your Fast Chat password",
            link: `/reset-password/#token=${token}&email=${encodeURIComponent(user.email)}`,
            expiresAt: at + RESET_TOKEN_TTL_MS,
          },
          at,
        );
      }
      save(state);
      return ok(null);
    },

    resetPassword(token, newPassword) {
      const at = now();
      const state = load();
      const passwordCheck = validatePassword(newPassword);
      if (!passwordCheck.ok) {
        save(state);
        return fail("invalid_password");
      }
      const tokenRecord = findEmailToken(state, token, "reset_password", at);
      if (!tokenRecord) {
        save(state);
        return fail("invalid_token");
      }
      const user = findUser(state, tokenRecord.userId);
      if (!user) {
        save(state);
        return fail("invalid_token");
      }
      tokenRecord.usedAt = at;
      const salt = makeSalt(random);
      user.passwordSalt = salt;
      user.passwordHash = hashPassword(newPassword, salt);
      // Password reset revokes every session but does not touch TOTP.
      revokeOtherSessions(state, user.id, null, at);
      if (state.activeTokenHash) {
        const active = state.sessions.find(
          (entry) => entry.tokenHash === state.activeTokenHash,
        );
        if (active?.userId === user.id) state.activeTokenHash = null;
      }
      queueSecurityNotice(state, user, "Your Fast Chat password was reset", at);
      save(state);
      return ok(null);
    },

    changePassword(currentPassword, newPassword) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user, session } = auth.value;
      // Accounts with no password yet (OIDC/passkey-only) may add one from a fresh
      // step-up session; existing passwords always require the current value.
      if (user.passwordHash !== null && user.passwordSalt !== null) {
        if (
          !timingSafeEqualHex(
            user.passwordHash,
            hashPassword(currentPassword, user.passwordSalt),
          )
        ) {
          save(state);
          return fail("invalid_credentials");
        }
      }
      const passwordCheck = validatePassword(newPassword);
      if (!passwordCheck.ok) {
        save(state);
        return fail("invalid_password");
      }
      const salt = makeSalt(random);
      user.passwordSalt = salt;
      user.passwordHash = hashPassword(newPassword, salt);
      revokeOtherSessions(state, user.id, session.id, at);
      queueSecurityNotice(
        state,
        user,
        "Your Fast Chat password was changed",
        at,
      );
      save(state);
      return ok(null);
    },

    completeMfa(challengeToken, method, code, device) {
      const at = now();
      const state = load();
      const hash = sha256Hex(challengeToken);
      const index = state.challenges.findIndex((entry) =>
        timingSafeEqualHex(entry.tokenHash, hash),
      );
      if (index < 0) {
        save(state);
        return fail("mfa_challenge_expired");
      }
      const challenge = state.challenges[index];
      if (challenge.expiresAt <= at || challenge.attempts >= MAX_MFA_ATTEMPTS) {
        state.challenges.splice(index, 1);
        save(state);
        return fail("mfa_challenge_expired");
      }
      const user = findUser(state, challenge.userId);
      if (!user) {
        state.challenges.splice(index, 1);
        save(state);
        return fail("mfa_challenge_expired");
      }
      if (method === "recovery_code" && !challenge.methods.includes(method)) {
        // Still count as a failed attempt; never reveal which methods exist.
        challenge.attempts += 1;
        save(state);
        return fail("invalid_code", {
          attemptsRemaining: Math.max(0, MAX_MFA_ATTEMPTS - challenge.attempts),
        });
      }
      const proof = verifySecondFactor(state, user, method, code, at);
      if (!proof.ok) {
        challenge.attempts += 1;
        const remaining = Math.max(0, MAX_MFA_ATTEMPTS - challenge.attempts);
        if (remaining === 0) state.challenges.splice(index, 1);
        save(state);
        return remaining === 0
          ? fail("mfa_challenge_expired", { attemptsRemaining: 0 })
          : fail("invalid_code", { attemptsRemaining: remaining });
      }
      state.challenges.splice(index, 1);
      const issued = issueSession(
        state,
        user,
        challenge.authMethod,
        true,
        device,
        at,
      );
      const grant = toGrant(state, issued.session, issued.rawToken, user);
      save(state);
      return ok({ kind: "session", grant });
    },

    listOidcProviders() {
      return clone(MOCK_OIDC_PROVIDERS as OidcProvider[]);
    },

    beginOidcAuth(providerId, intent) {
      const at = now();
      const state = load();
      const provider = providerById(providerId);
      if (!provider) {
        save(state);
        return fail("oidc_provider_unavailable");
      }
      let userId: string | null = null;
      if (intent === "link") {
        const auth = requireAuthAt(state, at);
        if (!auth.ok) {
          save(state);
          return auth;
        }
        const stepped = requireStepUp(auth.value);
        if (!stepped.ok) {
          save(state);
          return stepped;
        }
        userId = auth.value.user.id;
      }
      state.oidcStates = state.oidcStates.filter(
        (entry) => entry.expiresAt > at,
      );
      state.authCodes = state.authCodes.filter(
        (entry) => entry.expiresAt > at && entry.usedAt === null,
      );
      const oidcState: StoredOidcState = {
        state: randomToken("cts_", 16),
        providerId,
        intent,
        userId,
        expiresAt: at + 10 * 60 * 1000,
      };
      const code = randomToken("cta_", 24);
      const expiresAt = at + AUTH_CODE_TTL_MS;
      state.oidcStates.push(oidcState);
      state.authCodes.push({
        codeHash: sha256Hex(code),
        userId,
        providerId,
        intent,
        expiresAt,
        usedAt: null,
      });
      save(state);
      const authorizeUrl =
        `/auth/callback/#provider=${encodeURIComponent(providerId)}` +
        `&code=${encodeURIComponent(code)}&state=${encodeURIComponent(oidcState.state)}&intent=${intent}`;
      return ok({ authorizeUrl, expiresAt });
    },

    exchangeAuthCode(code, oidcState, device) {
      const at = now();
      const state = load();
      const codeHash = sha256Hex(code);
      const codeRecord = state.authCodes.find((entry) =>
        timingSafeEqualHex(entry.codeHash, codeHash),
      );
      if (
        !codeRecord ||
        codeRecord.usedAt !== null ||
        codeRecord.expiresAt <= at
      ) {
        save(state);
        return fail("invalid_grant");
      }
      const stateRecord = state.oidcStates.find(
        (entry) => entry.state === oidcState,
      );
      if (
        !stateRecord ||
        stateRecord.expiresAt <= at ||
        stateRecord.providerId !== codeRecord.providerId ||
        stateRecord.intent !== codeRecord.intent
      ) {
        save(state);
        return fail("invalid_grant");
      }
      codeRecord.usedAt = at;
      state.oidcStates = state.oidcStates.filter(
        (entry) => entry !== stateRecord,
      );

      const provider = providerById(codeRecord.providerId);
      if (!provider) {
        save(state);
        return fail("oidc_provider_unavailable");
      }
      const providerEmail = `${provider.id}.member@${OIDC_IDENTITY_DOMAIN}`;
      const email = normalizeEmail(providerEmail);

      if (codeRecord.intent === "link") {
        const user = codeRecord.userId
          ? findUser(state, codeRecord.userId)
          : undefined;
        if (!user) {
          save(state);
          return fail("unauthenticated");
        }
        const existing = state.identities.find(
          (identity) =>
            identity.provider === provider.id && identity.userId !== user.id,
        );
        const own = state.identities.find(
          (identity) =>
            identity.provider === provider.id && identity.userId === user.id,
        );
        if (existing || own) {
          save(state);
          return fail("identity_linked_elsewhere");
        }
        state.identities.push({
          provider: provider.id,
          displayName: provider.displayName,
          email,
          emailVerified: true,
          createdAt: at,
          userId: user.id,
        });
        save(state);
        const linked: LinkedOutcome = {
          kind: "linked",
          provider: provider.id,
          displayName: provider.displayName,
        };
        return ok(linked);
      }

      let user: StoredUser | undefined;
      const identity = state.identities.find(
        (entry) => entry.provider === provider.id,
      );
      if (identity) {
        user = findUser(state, identity.userId);
        if (!user) {
          save(state);
          return fail("oidc_provider_unavailable");
        }
      } else {
        const sameEmail = findUserByEmail(state, email);
        if (sameEmail && !sameEmail.emailVerified) {
          save(state);
          return fail("oidc_link_required");
        }
        if (sameEmail) {
          user = sameEmail;
        } else {
          user = {
            id: newId("usr_", random, 16),
            email,
            handle: uniqueHandle(state, `${provider.id}_member`),
            displayName: normalizeDisplayName(`${provider.displayName} member`),
            emailVerified: true,
            createdAt: at,
            passwordHash: null,
            passwordSalt: null,
          };
          state.users.push(user);
        }
        state.identities.push({
          provider: provider.id,
          displayName: provider.displayName,
          email,
          emailVerified: true,
          createdAt: at,
          userId: user.id,
        });
      }

      if (state.totp[user.id]) {
        const challenge = issueChallenge(state, user, "oidc", at);
        save(state);
        return ok({ kind: "mfa", challenge });
      }
      const issued = issueSession(state, user, "oidc", false, device, at);
      save(state);
      return ok({
        kind: "session",
        grant: toGrant(state, issued.session, issued.rawToken, user),
      });
    },

    beginOidcLink(providerId) {
      const at = now();
      const state = load();
      const provider = providerById(providerId);
      if (!provider) {
        save(state);
        return fail("oidc_provider_unavailable");
      }
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const own = state.identities.find(
        (identity) =>
          identity.provider === provider.id &&
          identity.userId === auth.value.user.id,
      );
      if (own) {
        save(state);
        return fail("identity_linked_elsewhere");
      }
      const other = state.identities.find(
        (identity) =>
          identity.provider === provider.id &&
          identity.userId !== auth.value.user.id,
      );
      if (other) {
        save(state);
        return fail("identity_linked_elsewhere");
      }
      const oidcState: StoredOidcState = {
        state: randomToken("cts_", 16),
        providerId,
        intent: "link",
        userId: auth.value.user.id,
        expiresAt: at + 10 * 60 * 1000,
      };
      const code = randomToken("cta_", 24);
      const expiresAt = at + AUTH_CODE_TTL_MS;
      state.oidcStates.push(oidcState);
      state.authCodes.push({
        codeHash: sha256Hex(code),
        userId: auth.value.user.id,
        providerId,
        intent: "link",
        expiresAt,
        usedAt: null,
      });
      save(state);
      const startUrl =
        `/auth/callback/#provider=${encodeURIComponent(providerId)}` +
        `&code=${encodeURIComponent(code)}&state=${encodeURIComponent(oidcState.state)}&intent=link`;
      return ok({ startUrl, expiresAt });
    },

    unlinkOidcIdentity(providerId) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user } = auth.value;
      const index = state.identities.findIndex(
        (identity) =>
          identity.provider === providerId && identity.userId === user.id,
      );
      if (index < 0) {
        save(state);
        return fail("identity_not_linked");
      }
      const providerCount = state.identities.filter(
        (identity) => identity.userId === user.id,
      ).length;
      const remaining = remainingAuthMethodCount(
        {
          user: publicUser(user),
          hasPassword: user.passwordHash !== null,
          mfa: mfaStatusFor(state, auth.value.session, user.id),
          passkeys: state.passkeys.filter((entry) => entry.userId === user.id),
          sessions: [],
          identities: state.identities.filter(
            (identity) => identity.userId === user.id,
          ),
          providers: [...MOCK_OIDC_PROVIDERS],
          stepUpExpiresAt: null,
        },
        "oidc",
      );
      if (providerCount <= 1 && remaining < 1) {
        save(state);
        return fail("last_auth_method");
      }
      state.identities.splice(index, 1);
      save(state);
      return ok(null);
    },

    listIdentities() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      save(state);
      return ok(
        state.identities
          .filter((identity) => identity.userId === auth.value.user.id)
          .map((identity) =>
            clone({
              provider: identity.provider,
              displayName: identity.displayName,
              email: identity.email,
              emailVerified: identity.emailVerified,
              createdAt: identity.createdAt,
            }),
          ),
      );
    },

    beginPasskeyAssertion(purpose, device) {
      const at = now();
      const state = load();
      state.ceremonies = state.ceremonies.filter(
        (entry) => entry.expiresAt > at,
      );
      if (purpose === "step_up") {
        const auth = requireAuthAt(state, at);
        if (!auth.ok) {
          save(state);
          return auth;
        }
        const passkey = state.passkeys
          .filter((entry) => entry.userId === auth.value.user.id)
          .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))[0];
        if (!passkey) {
          save(state);
          return fail("invalid_request");
        }
        const ceremony: StoredCeremony = {
          id: randomToken("ctc_", 12),
          kind: "passkey_step_up",
          challenge: base64UrlEncode(random(32)),
          userId: auth.value.user.id,
          sessionId: auth.value.session.id,
          passkeyId: passkey.id,
          attempts: 0,
          expiresAt: at + 5 * 60 * 1000,
        };
        state.ceremonies.push(ceremony);
        save(state);
        return ok({
          ceremonyId: ceremony.id,
          challenge: ceremony.challenge,
          expiresAt: ceremony.expiresAt,
        });
      }
      // Discoverable login: pick the most recently used passkey on a verified account.
      const candidates = state.passkeys
        .filter((passkey) => {
          const owner = findUser(state, passkey.userId);
          return owner !== undefined && owner.emailVerified;
        })
        .sort(
          (a, b) =>
            (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt),
        );
      const chosen = candidates[0];
      if (!chosen) {
        save(state);
        return fail("invalid_credentials");
      }
      const ceremony: StoredCeremony = {
        id: randomToken("ctc_", 12),
        kind: "passkey_login",
        challenge: base64UrlEncode(random(32)),
        userId: chosen.userId,
        sessionId: null,
        passkeyId: chosen.id,
        deviceId: validDeviceId(device?.deviceId) ?? state.deviceId,
        deviceName: sanitizeDeviceName(device?.deviceName),
        attempts: 0,
        expiresAt: at + 5 * 60 * 1000,
      };
      state.ceremonies.push(ceremony);
      save(state);
      return ok({
        ceremonyId: ceremony.id,
        challenge: ceremony.challenge,
        expiresAt: ceremony.expiresAt,
      });
    },

    finishPasskeyAssertion(ceremonyId) {
      const at = now();
      const state = load();
      const index = state.ceremonies.findIndex(
        (entry) =>
          entry.id === ceremonyId &&
          (entry.kind === "passkey_login" || entry.kind === "passkey_step_up"),
      );
      if (index < 0) {
        save(state);
        return fail("invalid_ceremony");
      }
      const ceremony = state.ceremonies[index];
      if (ceremony.expiresAt <= at) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("ceremony_expired");
      }
      if (ceremony.kind === "passkey_step_up") {
        const auth = requireAuthAt(state, at);
        if (!auth.ok) {
          save(state);
          return auth;
        }
        if (
          ceremony.sessionId !== auth.value.session.id ||
          ceremony.userId !== auth.value.user.id
        ) {
          save(state);
          return fail("invalid_ceremony");
        }
        const passkey = state.passkeys.find(
          (entry) =>
            entry.id === ceremony.passkeyId &&
            entry.userId === auth.value.user.id,
        );
        if (!passkey) {
          state.ceremonies.splice(index, 1);
          save(state);
          return fail("invalid_ceremony");
        }
        state.ceremonies.splice(index, 1);
        passkey.lastUsedAt = at;
        auth.value.session.stepUpAt = at;
        save(state);
        const outcome: PasskeyAssertionOutcome = {
          kind: "step_up",
          stepUpExpiresAt: at + STEP_UP_WINDOW_MS,
        };
        return ok(outcome);
      }

      const user = ceremony.userId
        ? findUser(state, ceremony.userId)
        : undefined;
      const passkey = state.passkeys.find(
        (entry) => entry.id === ceremony.passkeyId && entry.userId === user?.id,
      );
      if (!user || !passkey || !user.emailVerified) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("invalid_ceremony");
      }
      state.ceremonies.splice(index, 1);
      passkey.lastUsedAt = at;
      const issued = issueSession(
        state,
        user,
        "passkey",
        true,
        {
          deviceId: ceremony.deviceId ?? state.deviceId,
          deviceName: ceremony.deviceName ?? "",
        },
        at,
      );
      save(state);
      const outcome: PasskeyAssertionOutcome = {
        kind: "session",
        grant: toGrant(state, issued.session, issued.rawToken, user),
      };
      return ok(outcome);
    },

    listPasskeys() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      save(state);
      return ok(
        state.passkeys
          .filter((entry) => entry.userId === auth.value.user.id)
          .map((passkey) => clone(publicPasskey(passkey))),
      );
    },

    beginPasskeyRegistration() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const count = state.passkeys.filter(
        (entry) => entry.userId === auth.value.user.id,
      ).length;
      if (count >= MAX_PASSKEYS) {
        save(state);
        return fail("passkey_limit");
      }
      const ceremony: StoredCeremony = {
        id: randomToken("ctc_", 12),
        kind: "passkey_register",
        challenge: base64UrlEncode(random(32)),
        userId: auth.value.user.id,
        sessionId: auth.value.session.id,
        attempts: 0,
        expiresAt: at + 5 * 60 * 1000,
      };
      state.ceremonies.push(ceremony);
      save(state);
      return ok({
        ceremonyId: ceremony.id,
        challenge: ceremony.challenge,
        expiresAt: ceremony.expiresAt,
      });
    },

    finishPasskeyRegistration(ceremonyId, nameInput) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const index = state.ceremonies.findIndex(
        (entry) => entry.id === ceremonyId && entry.kind === "passkey_register",
      );
      if (index < 0) {
        save(state);
        return fail("invalid_ceremony");
      }
      const ceremony = state.ceremonies[index];
      if (ceremony.expiresAt <= at) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("ceremony_expired");
      }
      if (
        ceremony.userId !== auth.value.user.id ||
        ceremony.sessionId !== auth.value.session.id
      ) {
        save(state);
        return fail("invalid_ceremony");
      }
      const existing = state.passkeys.filter(
        (entry) => entry.userId === auth.value.user.id,
      );
      if (existing.length >= MAX_PASSKEYS) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("passkey_limit");
      }
      const rawName =
        nameInput !== undefined ? nameInput : `Passkey ${existing.length + 1}`;
      const nameCheck = validatePasskeyName(rawName);
      if (!nameCheck.ok) {
        save(state);
        return fail(nameCheck.reason);
      }
      state.ceremonies.splice(index, 1);
      const passkey: StoredPasskey = {
        id: newId("pk_", random),
        userId: auth.value.user.id,
        credentialIdHash: sha256Hex(base64UrlEncode(random(32))),
        name: nameCheck.value.slice(0, PASSKEY_NAME_MAX),
        transports: ["internal"],
        backupEligible: true,
        backupState: false,
        createdAt: at,
        lastUsedAt: null,
      };
      state.passkeys.push(passkey);
      save(state);
      return ok(clone(publicPasskey(passkey)));
    },

    deletePasskey(passkeyId) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user, session } = auth.value;
      const index = state.passkeys.findIndex(
        (entry) => entry.id === passkeyId && entry.userId === user.id,
      );
      if (index < 0) {
        save(state);
        return fail("not_found");
      }
      const overview = buildOverview(state, user, session, at);
      const remaining = remainingAuthMethodCount(overview, "passkey");
      if (remaining < 1) {
        save(state);
        return fail("last_auth_method");
      }
      state.passkeys.splice(index, 1);
      save(state);
      return ok(null);
    },

    getMfaStatus() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      save(state);
      return ok(mfaStatusFor(state, auth.value.session, auth.value.user.id));
    },

    beginTotpEnrollment() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user, session } = auth.value;
      if (state.totp[user.id]) {
        save(state);
        return fail("invalid_request");
      }
      const secretBase32 = base32Encode(random(20));
      const ceremony: StoredCeremony = {
        id: randomToken("ctc_", 12),
        kind: "totp_enroll",
        challenge: base64UrlEncode(random(16)),
        userId: user.id,
        sessionId: session.id,
        secretBase32,
        attempts: 0,
        expiresAt: at + TOTP_ENROLLMENT_TTL_MS,
      };
      state.ceremonies.push(ceremony);
      save(state);
      return ok({
        ceremonyId: ceremony.id,
        otpauthUri: buildOtpauthUri(user.email, secretBase32),
        secretBase32,
        expiresAt: ceremony.expiresAt,
      });
    },

    confirmTotpEnrollment(ceremonyId, code) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const index = state.ceremonies.findIndex(
        (entry) => entry.id === ceremonyId && entry.kind === "totp_enroll",
      );
      if (index < 0) {
        save(state);
        return fail("invalid_ceremony");
      }
      const ceremony = state.ceremonies[index];
      if (ceremony.expiresAt <= at || ceremony.attempts >= MAX_MFA_ATTEMPTS) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("ceremony_expired");
      }
      if (
        ceremony.userId !== auth.value.user.id ||
        ceremony.sessionId !== auth.value.session.id
      ) {
        save(state);
        return fail("invalid_ceremony");
      }
      if (state.totp[auth.value.user.id]) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("invalid_request");
      }
      const verification = verifyTotp(
        ceremony.secretBase32 ?? "",
        code,
        at,
        null,
      );
      if (!verification.ok || verification.step === null) {
        ceremony.attempts += 1;
        const remaining = MAX_MFA_ATTEMPTS - ceremony.attempts;
        if (remaining <= 0) {
          state.ceremonies.splice(index, 1);
          save(state);
          return fail("ceremony_expired", { attemptsRemaining: 0 });
        }
        save(state);
        return fail("invalid_code", { attemptsRemaining: remaining });
      }
      state.ceremonies.splice(index, 1);
      const { user, session } = auth.value;
      state.totp[user.id] = {
        secretBase32: ceremony.secretBase32 ?? "",
        enabledAt: at,
        lastUsedStep: verification.step,
      };
      const recoveryCodes = generateRecoveryCodes(state, user.id);
      revokeOtherSessions(state, user.id, session.id, at);
      queueSecurityNotice(
        state,
        user,
        "Authenticator codes were turned on",
        at,
      );
      save(state);
      return ok({ recoveryCodes });
    },

    disableTotp(method, code) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user, session } = auth.value;
      if (!state.totp[user.id]) {
        save(state);
        return fail("invalid_request");
      }
      const proof = verifySecondFactor(state, user, method, code, at);
      if (!proof.ok) {
        save(state);
        return proof;
      }
      delete state.totp[user.id];
      delete state.recoveryCodes[user.id];
      revokeOtherSessions(state, user.id, session.id, at);
      queueSecurityNotice(
        state,
        user,
        "Authenticator codes were turned off",
        at,
      );
      save(state);
      return ok(null);
    },

    regenerateRecoveryCodes(method, code) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user } = auth.value;
      if (!state.totp[user.id]) {
        save(state);
        return fail("invalid_request");
      }
      const proof = verifySecondFactor(state, user, method, code, at);
      if (!proof.ok) {
        save(state);
        return proof;
      }
      const recoveryCodes = generateRecoveryCodes(state, user.id);
      queueSecurityNotice(state, user, "Recovery codes were regenerated", at);
      save(state);
      return ok({ recoveryCodes });
    },

    stepUp(proof) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const { user, session } = auth.value;
      let verified = false;
      if (proof.method === "password") {
        if (user.passwordHash !== null && user.passwordSalt !== null) {
          verified = timingSafeEqualHex(
            user.passwordHash,
            hashPassword(proof.code ?? "", user.passwordSalt),
          );
        }
        if (!verified) {
          save(state);
          return fail("invalid_credentials");
        }
      } else if (proof.method === "totp" || proof.method === "recovery_code") {
        const result = verifySecondFactor(
          state,
          user,
          proof.method,
          proof.code ?? "",
          at,
        );
        if (!result.ok) {
          save(state);
          return result;
        }
      } else {
        save(state);
        return fail("invalid_request");
      }
      session.stepUpAt = at;
      save(state);
      return ok({ stepUpExpiresAt: at + STEP_UP_WINDOW_MS });
    },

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

  function publicPasskey(passkey: StoredPasskey): PasskeyInfo {
    return {
      id: passkey.id,
      name: passkey.name,
      transports: [...passkey.transports],
      backupEligible: passkey.backupEligible,
      backupState: passkey.backupState,
      createdAt: passkey.createdAt,
      lastUsedAt: passkey.lastUsedAt,
    };
  }

  function buildOverview(
    state: MockAuthState,
    user: StoredUser,
    session: StoredSession,
    at: number,
  ): SecurityOverview {
    return {
      user: publicUser(user),
      hasPassword: user.passwordHash !== null,
      mfa: mfaStatusFor(state, session, user.id),
      passkeys: state.passkeys
        .filter((entry) => entry.userId === user.id)
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(publicPasskey),
      sessions: state.sessions
        .filter(
          (entry) =>
            entry.userId === user.id &&
            entry.revokedAt === null &&
            entry.expiresAt > at,
        )
        .map((entry) => sessionInfo(state, entry))
        .sort(
          (a, b) =>
            Number(b.current) - Number(a.current) ||
            b.lastUsedAt - a.lastUsedAt,
        ),
      identities: state.identities
        .filter((entry) => entry.userId === user.id)
        .map((identity) => ({
          provider: identity.provider,
          displayName: identity.displayName,
          email: identity.email,
          emailVerified: identity.emailVerified,
          createdAt: identity.createdAt,
        })),
      providers: [...MOCK_OIDC_PROVIDERS],
      stepUpExpiresAt: session.stepUpAt + STEP_UP_WINDOW_MS,
    };
  }

  return backend;
}

/** Fresh in-memory storage helper for tests and SSR-safe fallbacks. */
export function createMemoryStorage(
  initial: Record<string, string> = {},
): StorageLike {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

/** Base32 helper kept here for preview hints that need to decode a secret. */
export function isValidBase32Secret(secret: string): boolean {
  return base32Decode(secret)?.length === 20;
}

/** Mock credential for tests: deterministic hex digest without exposing salts. */
export function passwordDigestForTest(
  password: string,
  saltHex: string,
): string {
  return hashPassword(password, saltHex);
}

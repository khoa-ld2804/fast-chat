import type { FieldError } from "../../../core/auth/flows.ts";
import type {
  AuthMe,
  AuthMethod,
  AuthOutcome,
  AuthResult,
  AuthUser,
  LinkedIdentity,
  LoginOutcome,
  MfaMethod,
  MfaStatus,
  OidcIntent,
  OidcProvider,
  PasskeyAssertionOutcome,
  PasskeyInfo,
  PreviewMail,
  RegistrationInput,
  SecurityOverview,
  SessionInfo,
  SessionOutcome,
  StepUpProof,
  TotpEnrollment,
} from "../../../core/auth/types.ts";

export const AUTH_STORAGE_KEY = "chat.auth.v1";
export const SCHEMA_VERSION = 1;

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

export interface StoredUser extends AuthUser {
  passwordHash: string | null;
  passwordSalt: string | null;
}

export interface StoredSession {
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

export type CeremonyKind =
  | "passkey_register"
  | "passkey_login"
  | "passkey_step_up"
  | "totp_enroll";

export interface StoredCeremony {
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

export interface StoredToken {
  hash: string;
  userId: string;
  purpose: "verify_email" | "reset_password";
  expiresAt: number;
  usedAt: number | null;
}

export interface StoredTotp {
  secretBase32: string;
  enabledAt: number;
  lastUsedStep: number | null;
}

export interface StoredRecoveryCode {
  codeHash: string;
  usedAt: number | null;
}

export interface StoredPasskey extends PasskeyInfo {
  userId: string;
  credentialIdHash: string;
}

export interface StoredIdentity extends LinkedIdentity {
  userId: string;
}

export interface StoredChallenge {
  tokenHash: string;
  userId: string;
  email: string;
  authMethod: AuthMethod;
  methods: MfaMethod[];
  expiresAt: number;
  attempts: number;
}

export interface StoredAuthCode {
  codeHash: string;
  userId: string | null;
  providerId: string;
  intent: OidcIntent;
  expiresAt: number;
  usedAt: number | null;
}

export interface StoredOidcState {
  state: string;
  providerId: string;
  intent: OidcIntent;
  userId: string | null;
  expiresAt: number;
}

export interface StoredLoginFailure {
  emailHash: string;
  count: number;
  firstAt: number;
  lastAttemptAt: number;
}

export type StoredMail = PreviewMail;

export interface MockAuthState {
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

export const OIDC_IDENTITY_DOMAIN = "sso.fast.chat";

export function emptyState(): MockAuthState {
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

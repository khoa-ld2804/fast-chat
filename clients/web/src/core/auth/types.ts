/* Pure auth + security domain types shared by the mock adapter and UI.
 * Mirrors proto/chat/v1/chat.proto AuthService/SessionService shapes while
 * staying serializable for Qwik props and localStorage. */

export type AuthMethod = "password" | "passkey" | "oidc";
export type MfaMethod = "totp" | "recovery_code";
export type StepUpMethod =
  | "passkey"
  | "totp"
  | "recovery_code"
  | "password"
  | "oidc";
export type OidcIntent = "login" | "link";

export type AuthErrorReason =
  | "invalid_email"
  | "invalid_password"
  | "invalid_handle"
  | "invalid_display_name"
  | "invalid_passkey_name"
  | "invalid_code"
  | "invalid_token"
  | "invalid_grant"
  | "invalid_request"
  | "invalid_credentials"
  | "invalid_ceremony"
  | "email_not_verified"
  | "email_taken"
  | "handle_taken"
  | "step_up_required"
  | "rate_limited"
  | "overloaded"
  | "mfa_challenge_expired"
  | "ceremony_expired"
  | "passkey_exists"
  | "passkey_limit"
  | "passkey_unsupported"
  | "last_auth_method"
  | "identity_linked_elsewhere"
  | "identity_not_linked"
  | "oidc_link_required"
  | "oidc_provider_unavailable"
  | "oidc_failed"
  | "session_expired"
  | "session_revoked"
  | "unauthenticated"
  | "not_found";

export interface AuthError {
  reason: AuthErrorReason;
  /** Only present on resource_exhausted/rate_limited. */
  retryAfterMs?: number;
  /** Attempts left before an MFA challenge or ceremony is invalidated. */
  attemptsRemaining?: number;
}

export type AuthResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AuthError };

export interface AuthUser {
  id: string;
  email: string;
  handle: string;
  displayName: string;
  emailVerified: boolean;
  createdAt: number;
}

export interface SessionGrant {
  token: string;
  sessionId: string;
  expiresAt: number;
  user: AuthUser;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  emailVerified: boolean;
  /** End of the fresh-auth window for sensitive operations. */
  stepUpExpiresAt: number;
}

export interface MfaChallenge {
  challengeToken: string;
  expiresAt: number;
  methods: MfaMethod[];
  /** Account email is kept client-side only for display and preview helpers. */
  email: string;
}

export type SessionOutcome = { kind: "session"; grant: SessionGrant };
export type MfaOutcome = { kind: "mfa"; challenge: MfaChallenge };
export type LinkedOutcome = {
  kind: "linked";
  provider: string;
  displayName: string;
};
export type LoginOutcome = SessionOutcome | MfaOutcome;
export type AuthOutcome = LoginOutcome | LinkedOutcome;

export interface SessionInfo {
  id: string;
  deviceId: string;
  deviceName: string;
  userAgent: string;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
  current: boolean;
}

export interface PasskeyInfo {
  id: string;
  name: string;
  transports: string[];
  backupEligible: boolean;
  backupState: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface LinkedIdentity {
  provider: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  createdAt: number;
}

export interface OidcProvider {
  id: string;
  displayName: string;
}

export interface MfaStatus {
  totpEnabled: boolean;
  recoveryCodesRemaining: number;
  stepUpExpiresAt: number | null;
}

export interface SecurityOverview {
  user: AuthUser;
  hasPassword: boolean;
  mfa: MfaStatus;
  passkeys: PasskeyInfo[];
  sessions: SessionInfo[];
  identities: LinkedIdentity[];
  providers: OidcProvider[];
  stepUpExpiresAt: number | null;
}

export interface TotpEnrollment {
  ceremonyId: string;
  otpauthUri: string;
  secretBase32: string;
  expiresAt: number;
}

export interface PasskeyRegistration {
  ceremonyId: string;
  challenge: string;
  expiresAt: number;
}

export interface AuthMe {
  user: AuthUser;
  session: SessionInfo;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  expiresAt: number;
  stepUpExpiresAt: number;
}

export type PasskeyAssertionOutcome =
  | { kind: "session"; grant: SessionGrant }
  | { kind: "step_up"; stepUpExpiresAt: number };

/** Mock-only preview email outbox entry (never part of the real API). */
export interface PreviewMail {
  id: string;
  kind: "verify_email" | "reset_password" | "security_notice";
  to: string;
  subject: string;
  link: string | null;
  createdAt: number;
  expiresAt: number | null;
}

export interface RegistrationInput {
  email: string;
  password: string;
  handle: string;
  displayName: string;
}

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  userAgent: string;
}

/** Serializable snapshot used by reactive hooks and screens. */
export interface AuthSnapshot {
  status: "loading" | "anonymous" | "authenticated";
  user: AuthUser | null;
  session: Omit<SessionGrant, "token"> | null;
  /** End of the fresh-auth window when authenticated. */
  stepUpExpiresAt: number | null;
}

export const INITIAL_AUTH_SNAPSHOT: AuthSnapshot = {
  status: "loading",
  user: null,
  session: null,
  stepUpExpiresAt: null,
};

/** Proof accepted by completeStepUp; code is a TOTP or recovery code. */
export interface StepUpProof {
  method: StepUpMethod;
  code?: string;
}

export type RecoveryCodeSource = "enroll" | "regenerate";

/** Actions that can wait behind a step-up prompt in the security panel. */
export type PendingSecurityAction =
  | { kind: "verify_only" }
  | { kind: "change_password" }
  | { kind: "start_totp" }
  | { kind: "disable_totp" }
  | { kind: "regenerate_recovery" }
  | { kind: "add_passkey" }
  | { kind: "delete_passkey"; passkeyId: string }
  | { kind: "link_identity"; providerId: string }
  | { kind: "unlink_identity"; providerId: string };

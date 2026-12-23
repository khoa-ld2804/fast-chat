/* Backend contract for remote auth RPC operations. */
import type {
  AuthMe,
  AuthOutcome,
  AuthResult,
  AuthUser,
  LinkedIdentity,
  LoginOutcome,
  MfaMethod,
  OidcIntent,
  OidcProvider,
  PasskeyAssertionOutcome,
  PasskeyInfo,
  SessionGrant,
  SessionInfo,
  StepUpProof,
  TotpEnrollment,
} from "../../../core/auth/types.ts";
import type { FieldError } from "../../../core/auth/flows.ts";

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
  changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<AuthResult<null>>;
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
  ): Promise<
    AuthResult<{
      ceremonyId: string;
      publicKeyOptionsJson: string;
      expiresAt: number;
    }>
  >;
  finishPasskeyRegistration(
    ceremonyId: string,
    credentialJson: string,
    name?: string,
  ): Promise<AuthResult<PasskeyInfo>>;
  beginPasskeyAssertion(
    purpose: "login" | "step_up",
    device?: { deviceId?: string; deviceName?: string },
  ): Promise<
    AuthResult<{
      ceremonyId: string;
      publicKeyOptionsJson: string;
      expiresAt: number;
    }>
  >;
  finishPasskeyAssertion(
    ceremonyId: string,
  ): Promise<AuthResult<PasskeyAssertionOutcome>>;
  listPasskeys(): Promise<AuthResult<PasskeyInfo[]>>;
  deletePasskey(passkeyId: string): Promise<AuthResult<null>>;
  listIdentities(): Promise<AuthResult<LinkedIdentity[]>>;
  unlinkOidcIdentity(providerId: string): Promise<AuthResult<null>>;
  beginOidcLink(
    providerId: string,
  ): Promise<AuthResult<{ startUrl: string; expiresAt: number }>>;
  completeStepUp(
    proof: StepUpProof,
  ): Promise<AuthResult<{ stepUpExpiresAt: number }>>;
  getMfaStatus(): Promise<
    AuthResult<{
      totpEnabled: boolean;
      recoveryCodesRemaining: number;
      stepUpExpiresAt: number | null;
    }>
  >;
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
  logout(): Promise<void>;
  logoutAll(): Promise<AuthResult<null>>;
  listSessions(): Promise<AuthResult<SessionInfo[]>>;
  revokeSession(sessionId: string): Promise<AuthResult<null>>;
  refreshSession(): Promise<AuthResult<{ token: string; expiresAt: number }>>;
  previewOutbox(email?: string): never[];
  previewTotpForCurrent(): { code: string; secondsRemaining: number } | null;
}

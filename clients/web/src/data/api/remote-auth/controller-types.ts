/* Public controller contract for the remote auth adapter. */
import type {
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
  StepUpProof,
  TotpEnrollment,
} from "../../../core/auth/types.ts";
import type { FieldError } from "../../../core/auth/flows.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";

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
  exchangeOidcCallback(
    code: string,
    state: string,
  ): Promise<AuthResult<AuthOutcome>>;
  refreshSession(): Promise<AuthResult<null>>;
}

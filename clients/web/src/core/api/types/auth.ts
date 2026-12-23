/* Users and authentication contracts: identity, sessions grant, passkeys,
 * OIDC identity linking, MFA, and step-up proof types. */

import type {
  AuthMethod,
  EmptyResponse,
  MfaMethod,
  PasskeyPurpose,
  PresenceStatus,
} from "./common";

export interface User {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  createdAt?: string;
  team?: string;
  /** Own profile only (GetMe); omitted for other users/events. */
  email?: string;
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  /** Preview-only presence labels (not part of proto User). */
  presence?: PresenceStatus;
  statusNote?: string;
}

export interface SessionGrant {
  token: string;
  sessionId: string;
  expiresAt: string;
  user: User;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  emailVerified: boolean;
  stepUpExpiresAt?: string;
}

export interface MfaChallenge {
  challengeToken: string;
  expiresAt: string;
  methods: MfaMethod[];
}

export interface AuthResult {
  session?: SessionGrant;
  mfa?: MfaChallenge;
}

export interface PasskeyInfo {
  id: string;
  name: string;
  transports: string[];
  backupEligible: boolean;
  backupState: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

export interface IdentityInfo {
  provider: string;
  email?: string;
  emailVerified: boolean;
  createdAt: string;
}

export interface OidcProviderInfo {
  id: string;
  displayName: string;
}

export interface MfaStatus {
  totpEnabled: boolean;
  recoveryCodesRemaining: number;
  stepUpExpiresAt?: string;
}

export interface StepUpGrant {
  stepUpExpiresAt: string;
}

export interface RegisterEmailRequest {
  email: string;
  password: string;
  handle: string;
  displayName?: string;
}

export interface RegisterEmailResponse {
  /** Mock convenience; proto response is empty (no account enumeration). */
  userId?: string;
  /** Mock convenience for verification flows; omitted in production shape. */
  verificationToken?: string;
}

export interface LoginEmailRequest {
  email: string;
  password: string;
  deviceId: string;
  deviceName?: string;
}

export interface VerifyEmailRequest {
  token: string;
}

export interface VerifyEmailResponse {
  userId?: string;
}

export interface ResendVerificationEmailRequest {
  email: string;
}

export interface ResendVerificationEmailResponse {
  /** Mock convenience only. */
  verificationToken?: string;
}

export interface RequestPasswordResetRequest {
  email: string;
}

export interface RequestPasswordResetResponse {
  /** Mock convenience only. */
  resetToken?: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export type ResetPasswordResponse = EmptyResponse;

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export type ChangePasswordResponse = EmptyResponse;

export interface BeginPasskeyRegistrationRequest {
  name?: string;
}

export interface BeginPasskeyRegistrationResponse {
  ceremonyId: string;
  publicKeyOptionsJson: string;
  expiresAt: string;
}

export interface FinishPasskeyRegistrationRequest {
  ceremonyId: string;
  credentialJson: string;
  name?: string;
}

export interface BeginPasskeyAssertionRequest {
  purpose: PasskeyPurpose;
  deviceId?: string;
  deviceName?: string;
}

export interface BeginPasskeyAssertionResponse {
  ceremonyId: string;
  publicKeyOptionsJson: string;
  expiresAt: string;
}

export interface FinishPasskeyAssertionRequest {
  ceremonyId: string;
  credentialJson: string;
}

export interface PasskeyAssertionResult {
  auth?: AuthResult;
  stepUp?: StepUpGrant;
}

export type ListPasskeysRequest = EmptyResponse;

export interface ListPasskeysResponse {
  passkeys: PasskeyInfo[];
}

export interface DeletePasskeyRequest {
  passkeyId: string;
}

export type DeletePasskeyResponse = EmptyResponse;

export type ListOidcProvidersRequest = EmptyResponse;

export interface ListOidcProvidersResponse {
  providers: OidcProviderInfo[];
}

export interface ExchangeAuthCodeRequest {
  code: string;
  deviceId: string;
  deviceName?: string;
}

export interface BeginOidcLinkRequest {
  providerId: string;
}

export interface BeginOidcLinkResponse {
  startUrl: string;
}

export interface UnlinkOidcIdentityRequest {
  providerId: string;
}

export type UnlinkOidcIdentityResponse = EmptyResponse;

export type ListIdentitiesRequest = EmptyResponse;

export interface ListIdentitiesResponse {
  identities: IdentityInfo[];
}

export interface CompleteMfaRequest {
  challengeToken: string;
  method: MfaMethod;
  code: string;
}

export type GetMfaStatusRequest = EmptyResponse;

export type BeginTotpEnrollmentRequest = EmptyResponse;

export interface BeginTotpEnrollmentResponse {
  ceremonyId: string;
  otpauthUri: string;
  secretBase32: string;
  expiresAt: string;
}

export interface ConfirmTotpEnrollmentRequest {
  ceremonyId: string;
  code: string;
}

export interface ConfirmTotpEnrollmentResponse {
  recoveryCodes: string[];
}

export interface DisableTotpRequest {
  method: MfaMethod;
  code: string;
}

export type DisableTotpResponse = EmptyResponse;

export interface RegenerateRecoveryCodesRequest {
  method: MfaMethod;
  code: string;
}

export interface RegenerateRecoveryCodesResponse {
  recoveryCodes: string[];
}

export type StepUpProof =
  | { kind: "password"; password: string }
  | { kind: "totp"; code: string }
  | { kind: "recovery_code"; code: string };

export interface StepUpRequest {
  proof: StepUpProof;
}

export interface StepUpResponse {
  stepUpExpiresAt: string;
}

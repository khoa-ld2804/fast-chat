/* Pure auth/security flows: registration normalization, step-up method
 * selection, lockout backoff, removal guards and display helpers. */

import {
  DISPLAY_NAME_MAX,
  HANDLE_MAX,
  HANDLE_MIN,
  LOGIN_FAILURE_LIMIT,
  LOGIN_FAILURE_WINDOW_MS,
  MAX_PASSKEYS,
  SESSION_TTL_MS,
  PASSKEY_NAME_MAX,
} from "./constants.ts";
import { deviceFromUserAgent } from "./labels.ts";
import type {
  AuthErrorReason,
  AuthSnapshot,
  PasskeyInfo,
  PendingSecurityAction,
  RegistrationInput,
  SecurityOverview,
  SessionGrant,
  StepUpMethod,
} from "./types.ts";
import {
  normalizeDisplayName,
  normalizeEmail,
  normalizeHandle,
  suggestHandle,
  validateDisplayName,
  validateEmail,
  validateHandle,
  validatePassword,
} from "./validation.ts";

export const DEVICE_ID_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

/** Build a device id matching `[A-Za-z0-9_-]{1,64}`. */
export function makeDeviceId(random: (length: number) => Uint8Array): string {
  const bytes = random(18);
  let id = "web_";
  for (let i = 0; i < bytes.length; i++)
    id += DEVICE_ID_ALPHABET[bytes[i] % DEVICE_ID_ALPHABET.length];
  return id;
}

/** Default display label for this browser, derived from the UA. */
export function deviceLabelFromUserAgent(userAgent: string): string {
  return deviceFromUserAgent(userAgent).slice(0, 64) || "This browser";
}

export type FieldError = {
  field: keyof RegistrationInput;
  reason: AuthErrorReason;
};

export type RegistrationValidation =
  | { ok: true; value: RegistrationInput }
  | { ok: false; errors: FieldError[]; first: FieldError };

/** Validate + normalize all registration fields; reports every field error. */
export function validateRegistration(
  input: RegistrationInput,
): RegistrationValidation {
  const errors: FieldError[] = [];
  const email = validateEmail(input.email);
  if (!email.ok) errors.push({ field: "email", reason: email.reason });
  const password = validatePassword(input.password);
  if (!password.ok) errors.push({ field: "password", reason: password.reason });
  const handle = validateHandle(input.handle);
  if (!handle.ok) errors.push({ field: "handle", reason: handle.reason });
  const handleValue = handle.ok ? handle.value : normalizeHandle(input.handle);
  const displayName =
    input.displayName.trim().length === 0
      ? { ok: true as const, value: normalizeDisplayName(input.handle) }
      : validateDisplayName(input.displayName);
  if (!displayName.ok)
    errors.push({ field: "displayName", reason: displayName.reason });
  if (errors.length > 0) return { ok: false, errors, first: errors[0] };

  return {
    ok: true,
    value: {
      email: email.ok ? email.value : normalizeEmail(input.email),
      password: password.ok ? password.value : input.password,
      handle: handleValue,
      displayName: (displayName.ok ? displayName.value : handleValue).slice(
        0,
        DISPLAY_NAME_MAX,
      ),
    },
  };
}

export interface RegistrationDraft {
  email: string;
  password: string;
  handle: string;
  displayName: string;
  /** True once the user has typed in the handle field. */
  handleTouched: boolean;
}

export const EMPTY_REGISTRATION: RegistrationDraft = {
  email: "",
  password: "",
  handle: "",
  displayName: "",
  handleTouched: false,
};

/** Update one draft field; auto-suggests the handle until edited manually. */
export function updateRegistrationDraft(
  draft: RegistrationDraft,
  field: keyof RegistrationInput,
  value: string,
): RegistrationDraft {
  if (field === "handle")
    return { ...draft, handle: value.toLowerCase(), handleTouched: true };
  const next = { ...draft, [field]: value };
  if (!draft.handleTouched && (field === "email" || field === "displayName")) {
    const source =
      field === "displayName" ? value : value.split("@")[0] || value;
    next.handle = suggestHandle(source);
  }
  return next;
}

/** Exponential backoff after 5 failures in a 15-minute window (cap 30 s). */
export function loginFailureDelayMs(failures: number): number {
  if (failures < LOGIN_FAILURE_LIMIT) return 0;
  return Math.min(30_000, 1000 * 2 ** (failures - LOGIN_FAILURE_LIMIT));
}

/** True while a failure window is still active. */
export function failureWindowActive(
  firstFailureAt: number,
  now: number,
): boolean {
  return now - firstFailureAt < LOGIN_FAILURE_WINDOW_MS;
}

/** Step-up freshness window. */
export function stepUpRemainingMs(
  expiresAt: number | null | undefined,
  now: number,
): number {
  if (expiresAt === null || expiresAt === undefined) return 0;
  return Math.max(0, expiresAt - now);
}

export function isStepUpFresh(
  expiresAt: number | null | undefined,
  now: number,
): boolean {
  return stepUpRemainingMs(expiresAt, now) > 0;
}

/** Sign-in methods still available after hypothetically removing one. */
export function remainingAuthMethodCount(
  overview: SecurityOverview,
  removing: "passkey" | "password" | "oidc" | "totp",
): number {
  const passkeys = overview.passkeys.length - (removing === "passkey" ? 1 : 0);
  const password = overview.hasPassword && removing !== "password" ? 1 : 0;
  const identities = overview.identities.length - (removing === "oidc" ? 1 : 0);
  const totp = overview.mfa.totpEnabled && removing !== "totp" ? 1 : 0;
  return (
    Math.max(0, passkeys) +
    Math.max(0, password) +
    Math.max(0, identities) +
    Math.max(0, totp)
  );
}

/** Whether removing a passkey would strip the last way in. */
export function canRemovePasskey(
  overview: SecurityOverview,
  passkey: PasskeyInfo,
): { ok: boolean; reason?: AuthErrorReason } {
  const index = overview.passkeys.findIndex((p) => p.id === passkey.id);
  if (index < 0) return { ok: false, reason: "not_found" };
  if (remainingAuthMethodCount(overview, "passkey") < 1)
    return { ok: false, reason: "last_auth_method" };
  return { ok: true };
}

export function canAddPasskey(overview: SecurityOverview): {
  ok: boolean;
  reason?: AuthErrorReason;
} {
  if (overview.passkeys.length >= MAX_PASSKEYS)
    return { ok: false, reason: "passkey_limit" };
  return { ok: true };
}

export function canRemoveIdentity(
  overview: SecurityOverview,
  provider: string,
): { ok: boolean; reason?: AuthErrorReason } {
  if (!overview.identities.some((identity) => identity.provider === provider)) {
    return { ok: false, reason: "identity_not_linked" };
  }
  if (remainingAuthMethodCount(overview, "oidc") < 1)
    return { ok: false, reason: "last_auth_method" };
  return { ok: true };
}

/**
 * Methods offered in step-up. Passkeys and TOTP are preferred; recovery codes
 * appear only when codes remain; password is offered only without TOTP
 * (docs/12 §10); single sign-on is never a step-up shortcut.
 */
export function availableStepUpMethods(
  overview: Pick<SecurityOverview, "hasPassword" | "mfa" | "passkeys">,
): StepUpMethod[] {
  const methods: StepUpMethod[] = [];
  if (overview.passkeys.length > 0) methods.push("passkey");
  if (overview.mfa.totpEnabled) {
    methods.push("totp");
    if (overview.mfa.recoveryCodesRemaining > 0) methods.push("recovery_code");
  } else if (overview.hasPassword) {
    methods.push("password");
  }
  return methods;
}

/** Default action resumed after step-up when nothing specific was pending. */
export function pendingLabel(action: PendingSecurityAction): string {
  switch (action.kind) {
    case "verify_only":
      return "Verify it’s you";
    case "change_password":
      return "Change your password";
    case "start_totp":
      return "Set up an authenticator app";
    case "disable_totp":
      return "Turn off authenticator codes";
    case "regenerate_recovery":
      return "Regenerate recovery codes";
    case "add_passkey":
      return "Add a passkey";
    case "delete_passkey":
      return "Remove passkey";
    case "link_identity":
      return "Connect single sign-on";
    case "unlink_identity":
      return "Disconnect single sign-on";
  }
}

/** Mask an email for generic confirmation copy (keeps domain). */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return email;
  const local = email.slice(0, at);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"•".repeat(Math.max(2, Math.min(6, local.length - visible.length)))}${email.slice(at)}`;
}

/** Snapshot derived from an authenticated SessionGrant. */
export function snapshotFromGrant(grant: SessionGrant): AuthSnapshot {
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

export const ANONYMOUS_SNAPSHOT: AuthSnapshot = {
  status: "anonymous",
  user: null,
  session: null,
  stepUpExpiresAt: null,
};

/** Email that a verification/reset link was most likely sent to. */
export function safeEmailHint(raw: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const valid = validateEmail(trimmed);
  return valid.ok ? valid.value : "";
}

/** Whether a link/flow token looks structurally plausible before calling. */
export function looksLikeToken(
  token: string | null | undefined,
  prefix = "ctv1_",
): boolean {
  if (!token) return false;
  const value = token.trim();
  return value.length >= 16 && value.length <= 256 && value.startsWith(prefix);
}

/** Preview-only token prefixes mirrored from docs/12. */
export const TOKEN_PREFIXES = {
  emailVerification: "ctv1_",
  passwordReset: "ctp1_",
  authCode: "cta_",
  mfaChallenge: "ctm_",
  ceremony: "ctc_",
  session: "ct1_",
} as const;

export function splitNewPasswordError(
  password: string,
): AuthErrorReason | null {
  const result = validatePassword(password);
  return result.ok ? null : result.reason;
}

export function defaultDisplayNameForHandle(handle: string): string {
  return handle.slice(0, DISPLAY_NAME_MAX);
}

export function defaultPasskeyName(count: number): string {
  return `Passkey ${count + 1}`.slice(0, PASSKEY_NAME_MAX);
}

/** Metadata used by link previews and tests. */
export const AUTH_LIMITS = {
  handleMin: HANDLE_MIN,
  handleMax: HANDLE_MAX,
  displayNameMax: DISPLAY_NAME_MAX,
  sessionTtlMs: SESSION_TTL_MS,
  maxPasskeys: MAX_PASSKEYS,
} as const;

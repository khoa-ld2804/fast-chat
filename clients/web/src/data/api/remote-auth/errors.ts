/* Error normalization and result wrapping for remote auth backend calls. */
import type {
  AuthError,
  AuthErrorReason,
  AuthResult,
} from "../../../core/auth/types.ts";
import { ChatApiError } from "../../../core/api/errors.ts";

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
    if (reason === "unavailable" || reason === "internal")
      reason = "overloaded";
    const mapped = (
      KNOWN_REASONS.has(reason) ? reason : "invalid_request"
    ) as AuthErrorReason;
    return {
      reason: mapped,
      ...(error.retryAfterMs !== undefined
        ? { retryAfterMs: error.retryAfterMs }
        : {}),
    };
  }
  return { reason: "overloaded" };
}

export async function run<T>(fn: () => Promise<T>): Promise<AuthResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    return { ok: false, error: toAuthError(error) };
  }
}

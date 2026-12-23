/* Shared auth-state constants for the remote auth adapter. */
import type {
  AuthErrorReason,
  AuthSnapshot,
} from "../../../core/auth/types.ts";

export const ANONYMOUS: AuthSnapshot = {
  status: "anonymous",
  user: null,
  session: null,
  stepUpExpiresAt: null,
};

export const SESSION_ENDING: ReadonlySet<AuthErrorReason> = new Set([
  "session_expired",
  "session_revoked",
  "unauthenticated",
  "invalid_token",
]);

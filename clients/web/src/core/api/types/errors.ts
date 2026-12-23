/* API failure contracts: stable error reasons and wire-shape error payloads. */

/** Stable machine error reasons (docs/10-limits-and-errors.md). */
export type ApiErrorReason =
  | "unauthenticated"
  | "permission_denied"
  | "not_found"
  | "already_exists"
  | "invalid_argument"
  | "failed_precondition"
  | "preference_version_conflict"
  | "email_not_verified"
  | "invalid_credentials"
  | "invalid_code"
  | "step_up_required"
  | "rate_limited"
  | "unavailable"
  | "not_implemented"
  | "internal"
  | (string & {});

/** Plain wire-shape error payload (proto ErrorInfo + transport status). */
export interface ApiErrorShape {
  reason: ApiErrorReason;
  message: string;
  field?: string;
  retryable?: boolean;
  retryAfterMs?: number;
  limit?: number;
  currentRevision?: number;
  stepUpMaxAgeS?: number;
  providerId?: string;
  action?: string;
  /** HTTP/Connect code name, e.g. "unauthenticated", "failed_precondition". */
  code?: string;
}

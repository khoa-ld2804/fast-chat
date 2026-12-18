/* Typed API errors with stable machine reasons (proto ErrorInfo parity). Pure TS. */
import type { ApiErrorReason, ApiErrorShape } from "./types";

export interface ChatApiErrorInit extends Partial<Omit<ApiErrorShape, "reason" | "message">> {
  cause?: unknown;
}

const STATUS_BY_REASON: Record<string, string> = {
  unauthenticated: "unauthenticated",
  invalid_credentials: "unauthenticated",
  email_not_verified: "unauthenticated",
  invalid_code: "unauthenticated",
  step_up_required: "permission_denied",
  permission_denied: "permission_denied",
  not_found: "not_found",
  already_exists: "already_exists",
  invalid_argument: "invalid_argument",
  failed_precondition: "failed_precondition",
  preference_version_conflict: "failed_precondition",
  rate_limited: "resource_exhausted",
  unavailable: "unavailable",
  not_implemented: "unimplemented",
  internal: "internal",
};

export class ChatApiError extends Error {
  readonly reason: ApiErrorReason;
  readonly code: string;
  readonly field?: string;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly limit?: number;
  readonly currentRevision?: number;
  readonly stepUpMaxAgeS?: number;
  readonly providerId?: string;
  readonly action?: string;
  override readonly cause?: unknown;

  constructor(reason: ApiErrorReason, message: string, init: ChatApiErrorInit = {}) {
    super(message);
    this.name = "ChatApiError";
    this.reason = reason;
    this.code = init.code ?? STATUS_BY_REASON[reason] ?? "unknown";
    this.field = init.field;
    this.retryable = init.retryable ?? false;
    this.retryAfterMs = init.retryAfterMs;
    this.limit = init.limit;
    this.currentRevision = init.currentRevision;
    this.stepUpMaxAgeS = init.stepUpMaxAgeS;
    this.providerId = init.providerId;
    this.action = init.action;
    this.cause = init.cause;
  }

  toShape(): ApiErrorShape {
    const shape: ApiErrorShape = {
      reason: this.reason,
      message: this.message,
      code: this.code,
      retryable: this.retryable,
    };
    if (this.field !== undefined) shape.field = this.field;
    if (this.retryAfterMs !== undefined) shape.retryAfterMs = this.retryAfterMs;
    if (this.limit !== undefined) shape.limit = this.limit;
    if (this.currentRevision !== undefined) shape.currentRevision = this.currentRevision;
    if (this.stepUpMaxAgeS !== undefined) shape.stepUpMaxAgeS = this.stepUpMaxAgeS;
    if (this.providerId !== undefined) shape.providerId = this.providerId;
    if (this.action !== undefined) shape.action = this.action;
    return shape;
  }

  toJSON(): ApiErrorShape {
    return this.toShape();
  }
}

export function isChatApiError(value: unknown): value is ChatApiError {
  return value instanceof ChatApiError;
}

/** Coerce transport/plain wire errors into ChatApiError without double wrapping. */
export function toChatApiError(error: unknown, fallbackReason: ApiErrorReason = "internal"): ChatApiError {
  if (error instanceof ChatApiError) return error;
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const nested = record.error ?? record.details;
    if (nested && nested !== error) {
      const fromNested = toChatApiError(nested, fallbackReason);
      if (fromNested.reason !== fallbackReason || fromNested !== error) return fromNested;
    }
    const reason =
      typeof record.reason === "string"
        ? record.reason
        : typeof record.code === "string"
          ? record.code
          : fallbackReason;
    const message =
      typeof record.message === "string" && record.message
        ? record.message
        : `API request failed (${reason})`;
    const init: ChatApiErrorInit = {};
    if (typeof record.code === "string") init.code = record.code;
    if (typeof record.field === "string") init.field = record.field;
    if (typeof record.retryable === "boolean") init.retryable = record.retryable;
    if (typeof record.retryAfterMs === "number") init.retryAfterMs = record.retryAfterMs;
    if (typeof record.limit === "number") init.limit = record.limit;
    if (typeof record.currentRevision === "number") init.currentRevision = record.currentRevision;
    if (typeof record.stepUpMaxAgeS === "number") init.stepUpMaxAgeS = record.stepUpMaxAgeS;
    if (typeof record.providerId === "string") init.providerId = record.providerId;
    if (typeof record.action === "string") init.action = record.action;
    init.cause = error;
    return new ChatApiError(reason, message, init);
  }
  if (typeof error === "string") return new ChatApiError(fallbackReason, error, { cause: error });
  return new ChatApiError(fallbackReason, "Unexpected API failure", { cause: error });
}

export const apiErrors = {
  unauthenticated(message = "Sign in required"): ChatApiError {
    return new ChatApiError("unauthenticated", message, { retryable: false });
  },
  invalidCredentials(message = "Email or password is incorrect"): ChatApiError {
    return new ChatApiError("invalid_credentials", message, { field: "password" });
  },
  emailNotVerified(message = "Verify your email before signing in"): ChatApiError {
    return new ChatApiError("email_not_verified", message, { action: "verify_email" });
  },
  permissionDenied(message = "You do not have permission to do that"): ChatApiError {
    return new ChatApiError("permission_denied", message);
  },
  notFound(message = "Not found"): ChatApiError {
    return new ChatApiError("not_found", message);
  },
  invalidArgument(message: string, field?: string, limit?: number): ChatApiError {
    return new ChatApiError("invalid_argument", message, { field, limit });
  },
  conflict(message: string, init: ChatApiErrorInit = {}): ChatApiError {
    return new ChatApiError("failed_precondition", message, init);
  },
  preferenceConflict(currentRevision: number, message = "Preferences changed on another device"): ChatApiError {
    return new ChatApiError("preference_version_conflict", message, {
      currentRevision,
      retryable: true,
    });
  },
  stepUpRequired(maxAgeS = 300): ChatApiError {
    return new ChatApiError("step_up_required", "Confirm your identity to continue", {
      stepUpMaxAgeS: maxAgeS,
      action: "reauth",
    });
  },
  invalidCode(message = "Code is incorrect or expired", field?: string): ChatApiError {
    return new ChatApiError("invalid_code", message, { field });
  },
  unavailable(message = "Service temporarily unavailable", retryAfterMs?: number): ChatApiError {
    return new ChatApiError("unavailable", message, {
      retryable: true,
      retryAfterMs,
    });
  },
  notImplemented(message = "Not implemented in this mock"): ChatApiError {
    return new ChatApiError("not_implemented", message);
  },
};

/* Mock Projects backend error constructors, request validation, limit/clone/time helpers. */
import { ChatApiError } from "../../../core/api/errors.ts";
import { isValidClientRequestId } from "../../../core/projects/validation.ts";
/* ---------------- error helpers ---------------- */

export function pmError(
  reason: string,
  message: string,
  opts: {
    code?: string;
    field?: string;
    limit?: number;
    currentRevision?: number;
    retryable?: boolean;
  } = {},
): ChatApiError {
  return new ChatApiError(reason, message, {
    code: opts.code ?? codeForReason(reason),
    ...(opts.field ? { field: opts.field } : {}),
    ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
    ...(opts.currentRevision !== undefined
      ? { currentRevision: opts.currentRevision }
      : {}),
    ...(opts.retryable !== undefined ? { retryable: opts.retryable } : {}),
  });
}

function codeForReason(reason: string): string {
  if (reason.endsWith("_not_found")) return "not_found";
  if (
    reason === "project_permission_denied" ||
    reason === "not_comment_author"
  ) {
    return "permission_denied";
  }
  if (
    reason === "project_key_exists" ||
    reason === "label_name_exists" ||
    reason === "section_name_exists" ||
    reason === "link_exists" ||
    reason === "attachment_already_bound"
  ) {
    return "already_exists";
  }
  if (
    reason === "version_conflict" ||
    reason.endsWith("_required") ||
    reason === "comment_deleted" ||
    reason === "section_not_empty" ||
    reason === "not_workspace_member" ||
    reason === "attachment_not_ready"
  ) {
    return "failed_precondition";
  }
  if (reason === "conflict") return "aborted";
  if (
    reason.endsWith("_limit_reached") ||
    reason === "rate_limited" ||
    reason === "overloaded"
  ) {
    return "resource_exhausted";
  }
  if (reason.startsWith("invalid_")) return "invalid_argument";
  return "internal";
}

export function invalid(
  reason: string,
  message: string,
  field?: string,
  limit?: number,
): ChatApiError {
  return pmError(reason, message, { field, limit });
}

export function notFound(reason: string, message: string): ChatApiError {
  return pmError(reason, message);
}

export function requireRequestId(
  value: string | undefined,
  field = "clientRequestId",
): string {
  if (!isValidClientRequestId(value)) {
    throw invalid(
      "invalid_request_id",
      "clientRequestId must be 1–64 letters, digits, _ or -",
      field,
    );
  }
  return value;
}

export function clampLimit(
  value: number | undefined,
  def: number,
  max: number,
): number {
  if (!Number.isFinite(value ?? def)) return def;
  return Math.min(max, Math.max(1, Math.floor(value ?? def)));
}

export function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export function nowIso(ms: number): string {
  return new Date(ms).toISOString();
}

/* Cursor pagination parsing for list endpoints. */

export function parseCursorOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  const match = /^o:(\d+)$/.exec(cursor);
  if (!match) return 0;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

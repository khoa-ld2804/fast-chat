import { ConnectError, Code } from "@connectrpc/connect";
import { ErrorInfoSchema } from "../../../gen/chat/v1/chat_pb";
import {
  ChatApiError,
  toChatApiError,
  type ChatApiErrorInit,
} from "../../../core/api/errors";

/* --------------------------- error mapping ---------------------------- */

const REASON_BY_CODE: Partial<Record<Code, string>> = {
  [Code.Unauthenticated]: "unauthenticated",
  [Code.PermissionDenied]: "permission_denied",
  [Code.NotFound]: "not_found",
  [Code.AlreadyExists]: "already_exists",
  [Code.InvalidArgument]: "invalid_argument",
  [Code.FailedPrecondition]: "failed_precondition",
  [Code.ResourceExhausted]: "rate_limited",
  [Code.Unavailable]: "unavailable",
  [Code.Unimplemented]: "not_implemented",
  [Code.Internal]: "internal",
  [Code.Unknown]: "internal",
  [Code.DeadlineExceeded]: "unavailable",
  [Code.Canceled]: "unavailable",
};

export function mapConnectError(error: unknown): ChatApiError {
  try {
    const ce = ConnectError.from(error);
    const info = ce.findDetails(ErrorInfoSchema)[0];
    const reason = info?.reason || REASON_BY_CODE[ce.code] || "internal";
    const init: Partial<Omit<ChatApiErrorInit, "cause">> & { cause?: unknown } =
      {
        cause: error,
        code:
          (ce.code as unknown as { toString?: () => string })?.toString?.() ??
          undefined,
        field: info?.field || undefined,
        retryable: info?.retryable || ce.code === Code.Unavailable,
        retryAfterMs: info?.retryAfterMs
          ? Number(info.retryAfterMs)
          : undefined,
        limit: info?.limit ? Number(info.limit) : undefined,
        currentRevision: info?.currentRevision
          ? Number(info.currentRevision)
          : undefined,
        stepUpMaxAgeS: info?.stepUpMaxAgeS
          ? Number(info.stepUpMaxAgeS)
          : undefined,
        providerId: info?.providerId || undefined,
        action: info?.action || undefined,
      };
    return new ChatApiError(reason, ce.rawMessage || ce.message, init);
  } catch {
    return toChatApiError(error);
  }
}

export async function rpc<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw mapConnectError(error);
  }
}

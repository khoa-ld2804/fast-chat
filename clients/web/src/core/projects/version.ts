/* Version / idempotency / error helpers for PM writes (docs/13 §5, §10).
 * Pure TS, no transport imports: accepts duck-typed ChatApiError shapes. */
import type { ProjectError, ProjectErrorCode } from "./types.ts";

export interface ErrorLike {
  reason?: unknown;
  message?: unknown;
  code?: unknown;
  field?: unknown;
  limit?: unknown;
  currentRevision?: unknown;
  retryable?: unknown;
  retryAfterMs?: unknown;
}

export interface VersionedEntity {
  id: string;
  version: number;
}

export function isVersionConflict(error: unknown): boolean {
  const err = error as ErrorLike | null | undefined;
  return err?.reason === "version_conflict" || err?.reason === "preference_version_conflict";
}

export function isAnchorConflict(error: unknown): boolean {
  const err = error as ErrorLike | null | undefined;
  return err?.reason === "conflict" && (err.code === "aborted" || err.retryable === true);
}

export function isRetryableError(error: unknown): boolean {
  const err = error as ErrorLike | null | undefined;
  if (!err) return false;
  if (isVersionConflict(error)) return false;
  if (err.reason === "unavailable" || err.reason === "rate_limited" || err.reason === "overloaded") {
    return true;
  }
  if (err.retryable === true) return true;
  return err.code === "aborted" || err.code === "unavailable";
}

/** Map an arbitrary thrown error into the stable ProjectError taxonomy. */
export function toProjectError(error: unknown): ProjectError {
  const err = (error ?? {}) as ErrorLike;
  const reason = typeof err.reason === "string" ? err.reason : "internal";
  const code = projectErrorCode(typeof err.code === "string" ? err.code : "", reason);
  const out: ProjectError = {
    code,
    reason,
    message: typeof err.message === "string" && err.message ? err.message : "Request failed",
  };
  if (typeof err.field === "string") out.field = err.field;
  if (typeof err.limit === "number") out.limit = err.limit;
  if (typeof err.currentRevision === "number") out.currentRevision = err.currentRevision;
  if (typeof err.retryable === "boolean") out.retryable = err.retryable;
  if (typeof err.retryAfterMs === "number") out.retryAfterMs = err.retryAfterMs;
  return out;
}

function projectErrorCode(transportCode: string, reason: string): ProjectErrorCode {
  const known: readonly ProjectErrorCode[] = [
    "invalid_argument",
    "not_found",
    "permission_denied",
    "already_exists",
    "failed_precondition",
    "aborted",
    "resource_exhausted",
    "unauthenticated",
    "unavailable",
    "internal",
  ];
  const candidates = [transportCode, reason];
  for (const candidate of candidates) {
    if ((known as readonly string[]).includes(candidate)) {
      return candidate as ProjectErrorCode;
    }
  }
  if (reason === "version_conflict") return "failed_precondition";
  if (reason === "conflict") return "aborted";
  if (reason.endsWith("_not_found")) return "not_found";
  if (reason.endsWith("_limit_reached")) return "resource_exhausted";
  if (reason === "project_permission_denied") return "permission_denied";
  if (reason === "project_key_exists") return "already_exists";
  if (reason.endsWith("_required")) return "failed_precondition";
  if (reason.startsWith("invalid_")) return "invalid_argument";
  if (reason === "rate_limited" || reason === "overloaded") return "resource_exhausted";
  return "internal";
}

export interface VersionCheckResult<T extends VersionedEntity> {
  ok: boolean;
  current?: T;
  currentVersion?: number;
}

/** Client-side stale-write pre-check before issuing a versioned RPC. */
export function checkBaseVersion<T extends VersionedEntity>(
  entity: T | undefined | null,
  baseVersion: number,
): VersionCheckResult<T> {
  if (!entity) return { ok: false };
  if (entity.version !== baseVersion) {
    return { ok: false, current: entity, currentVersion: entity.version };
  }
  return { ok: true, current: entity, currentVersion: entity.version };
}

/**
 * Reconcile a versioned entity after a pending optimistic mutation:
 * - If server snapshot version > base, server wins.
 * - If server version === base and pending still queued, keep optimistic copy.
 */
export function reconcileVersioned<T extends { version: number }>(
  server: T,
  baseVersion: number,
  optimistic: T | null,
): T {
  if (optimistic && server.version === baseVersion && optimistic.version > baseVersion) {
    return optimistic;
  }
  return server;
}

/* ---------------- idempotency keys / client ids ---------------- */

let fallbackCounter = 0;

/** Generate an allowed client request id (1–64 chars [A-Za-z0-9_-]). */
export function newClientRequestId(prefix = "req"): string {
  const globalCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const uuid =
    globalCrypto && typeof globalCrypto.randomUUID === "function"
      ? globalCrypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${(fallbackCounter += 1).toString(36)}`;
  return `${prefix}_${uuid}`.slice(0, 64);
}

export function newClientId(prefix: string): string {
  return newClientRequestId(prefix);
}

/** Format the human task key `<project.key>-<number>` (e.g. OPS-12). */
export function formatTaskKey(projectKey: string, taskNumber: number): string {
  return `${projectKey}-${taskNumber}`;
}

/** Stable optimistic/pending entity key for outbox coalescing. */
export function entityKey(kind: string, id: string): string {
  return `${kind}:${id}`;
}

export interface OutboxEntry {
  key: string;
  method: string;
  input: Record<string, unknown>;
  baseVersion?: number;
  createdAtMs: number;
  attempts: number;
  inFlight: boolean;
}

/**
 * Coalesce an outbox entry: at most one in-flight mutation per entity key;
 * edits to the same entity while a mutation is queued are merged (last wins
 * for fields, baseVersion preserved from the first).
 */
export function enqueueOutbox(
  entries: readonly OutboxEntry[],
  next: OutboxEntry,
): OutboxEntry[] {
  const index = entries.findIndex((entry) => entry.key === next.key);
  if (index < 0) return [...entries, next];
  const existing = entries[index];
  if (existing.inFlight) return [...entries, next];
  const merged: OutboxEntry = {
    ...next,
    baseVersion: existing.baseVersion ?? next.baseVersion,
    createdAtMs: existing.createdAtMs,
    attempts: existing.attempts,
    input: { ...existing.input, ...next.input },
  };
  return entries.map((entry, i) => (i === index ? merged : entry));
}

/** Coalesce queued offline edits for one key into a single payload. */
export function coalesceOutboxEntries(entries: readonly OutboxEntry[]): OutboxEntry[] {
  const byKey = new Map<string, OutboxEntry>();
  const order: string[] = [];
  for (const entry of entries) {
    const existing = byKey.get(entry.key);
    if (!existing) {
      byKey.set(entry.key, entry);
      order.push(entry.key);
      continue;
    }
    if (existing.inFlight) {
      // Keep a second entry queued after the in-flight one under a suffix key.
      const queuedKey = `${entry.key}#queued`;
      const queued = byKey.get(queuedKey);
      if (queued) {
        byKey.set(queuedKey, {
          ...queued,
          input: { ...queued.input, ...entry.input },
          baseVersion: queued.baseVersion,
        });
      } else {
        byKey.set(queuedKey, { ...entry, key: queuedKey, baseVersion: undefined, inFlight: false });
        order.push(queuedKey);
      }
      continue;
    }
    byKey.set(entry.key, {
      ...entry,
      baseVersion: existing.baseVersion ?? entry.baseVersion,
      createdAtMs: existing.createdAtMs,
      attempts: existing.attempts,
      input: { ...existing.input, ...entry.input },
    });
  }
  return order.map((key) => byKey.get(key)!).filter(Boolean);
}

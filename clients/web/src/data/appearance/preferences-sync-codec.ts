/* Pure parsing, normalization, conflict detection, and idempotency helpers
 * for appearance preferences synchronization. No Qwik/browser imports at top
 * level so Node tests can drive the controller deterministically. */
import {
  normalizeAppearancePreferences,
  type AppearancePreferences,
  type PreferencesEnvelope,
} from "../../core/appearance/preferences.ts";
import type { PendingPreferences } from "./preferences-sync-types.ts";

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
let requestCounter = 0;

/** Monotonic-ish UUIDv7-style idempotency key valid for UpdatePreferences. */
export function createClientRequestId(nowMs: number): string {
  requestCounter = (requestCounter + 1) % 46656;
  let random: string;
  try {
    const bytes = new Uint8Array(6);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    random = Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0"))
      .join("")
      .slice(0, 10);
  } catch {
    random = Math.random().toString(36).slice(2, 12);
  }
  const time = Math.max(0, Math.floor(nowMs)).toString(36);
  const seq = requestCounter.toString(36).padStart(3, "0");
  return `req_${time}_${seq}_${random}`.slice(0, 64);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizeVersion(value: unknown): number | null {
  if (typeof value === "bigint") {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    const n = Math.floor(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || "Preferences sync failed";
  if (isRecord(error) && typeof error.message === "string" && error.message) {
    return error.message;
  }
  if (typeof error === "string" && error) return error;
  return "Preferences sync failed";
}

/** Detect preference_version_conflict (or a failure carrying current revision). */
export function readConflict(error: unknown): { conflict: boolean; currentVersion: number | null } {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  let conflict = false;
  let currentVersion: number | null = null;
  while (queue.length > 0) {
    const item = queue.shift();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    if (item instanceof Error && item.cause) queue.push(item.cause);
    if (!isRecord(item)) {
      if (typeof item === "string" && /preference_version_conflict/i.test(item)) conflict = true;
      continue;
    }
    if (item.cause) queue.push(item.cause);
    for (const key of ["code", "name", "reason", "message", "rawMessage"]) {
      const text = item[key];
      if (
        typeof text === "string" &&
        /(preference_version_conflict|failed_precondition|version[_ ]conflict)/i.test(text)
      ) {
        conflict = true;
      }
    }
    for (const key of [
      "currentRevision",
      "current_revision",
      "currentVersion",
      "current_version",
      "version",
    ]) {
      const parsed = normalizeVersion(item[key]);
      if (parsed !== null) {
        currentVersion = currentVersion === null ? parsed : Math.max(currentVersion, parsed);
      }
    }
  }
  return { conflict: conflict || currentVersion !== null, currentVersion };
}

export function parsePending(
  raw: string | null,
  now: () => number,
): PendingPreferences | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || !isRecord(value.preferences)) return null;
    const revision =
      typeof value.revision === "number" && Number.isFinite(value.revision) && value.revision > 0
        ? Math.floor(value.revision)
        : 1;
    const updatedAt =
      typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
        ? value.updatedAt
        : 0;
    const expectedVersion = normalizeVersion(value.expectedVersion) ?? 0;
    const clientRequestId =
      typeof value.clientRequestId === "string" && REQUEST_ID_RE.test(value.clientRequestId)
        ? value.clientRequestId
        : createClientRequestId(now());
    return {
      preferences: normalizeAppearancePreferences(value.preferences),
      revision,
      updatedAt,
      expectedVersion,
      clientRequestId,
    };
  } catch {
    return null;
  }
}

export function parseEnvelope(raw: unknown): PreferencesEnvelope | null {
  if (!isRecord(raw)) return null;
  const prefsRaw = isRecord(raw.preferences)
    ? raw.preferences
    : isRecord(raw.appearance)
      ? raw.appearance
      : null;
  const version = normalizeVersion(raw.version);
  if (!prefsRaw || version === null) return null;
  return { preferences: normalizeAppearancePreferences(prefsRaw), version };
}

/** Normalize a server push echo (preferences or appearance carrier). */
export function normalizeEchoedPreferences(raw: unknown): AppearancePreferences | null {
  if (!isRecord(raw)) return null;
  const prefsRaw = isRecord(raw.preferences)
    ? raw.preferences
    : isRecord(raw.appearance)
      ? raw.appearance
      : null;
  return prefsRaw ? normalizeAppearancePreferences(prefsRaw) : null;
}

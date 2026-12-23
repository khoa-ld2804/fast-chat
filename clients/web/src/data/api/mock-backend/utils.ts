import { apiErrors } from "../../../core/api/index.ts";
import { normalizeAppearancePreferences } from "../../../core/appearance/preferences.ts";
import type { AppearancePreferences } from "../../../core/api/types.ts";
import type { ApiStorage, MockBackendOptions } from "./types.ts";

const encoder = new TextEncoder();

export function utf8(value: string): number {
  return encoder.encode(value).length;
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function defaultAppearance(): AppearancePreferences {
  return normalizeAppearancePreferences({});
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function safeStorage(options: MockBackendOptions): ApiStorage | null {
  if (options.storage !== undefined) return options.storage;
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* storage blocked */
  }
  return null;
}

export function defaultNow(): number {
  return Date.now();
}

export function iso(ms: number): string {
  return new Date(ms).toISOString();
}

export function idempotencyKey(
  value: string | undefined,
  field: string,
): string | null {
  if (value === undefined || value === "") return null;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw apiErrors.invalidArgument(
      "Request id must be 1–64 letters, digits, _ or -",
      field,
    );
  }
  return value;
}

export function codePointLength(value: string): number {
  return [...value].length;
}

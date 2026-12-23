/* Shared fixtures and builders for appearance preference sync tests.
 * Keeps deterministic in-memory storage, default dark/discord preferences,
 * envelopes, deferred promises, and conflict errors consistent across suites. */
import { DEFAULT_DESIGN_SETTINGS } from "../design.ts";
import { toAppearancePreferences, type AppearancePreferences } from "../preferences.ts";
import type {
  PreferencesEnvelope,
  SyncStorage,
} from "../../../data/appearance/preferences-sync.ts";

export function memoryStorage(): SyncStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

export function prefs(overrides: Partial<AppearancePreferences> = {}): AppearancePreferences {
  return {
    ...toAppearancePreferences(DEFAULT_DESIGN_SETTINGS, { mode: "dark", palette: "discord" }),
    ...overrides,
  };
}

export function envelope(preferences: AppearancePreferences, version: number): PreferencesEnvelope {
  return { preferences, version };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function conflictError(currentRevision?: number): Error & {
  code: string;
  currentRevision?: number;
} {
  const error = new Error("preference_version_conflict") as Error & {
    code: string;
    currentRevision?: number;
  };
  error.code = "preference_version_conflict";
  if (currentRevision !== undefined) error.currentRevision = currentRevision;
  return error;
}

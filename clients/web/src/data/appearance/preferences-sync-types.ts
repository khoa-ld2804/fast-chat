/* Types and constants for appearance preferences synchronization.
 * Defines the pending DTO, transport adapter contract, controller facade,
 * status/result shapes, and persistence key shared by the sync modules. */
import type { AppearancePreferences, PreferencesEnvelope } from "../../core/appearance/preferences.ts";

export type { PreferencesEnvelope };

export const PENDING_PREFERENCES_KEY = "chat.design.pending.v1";

/** Optimistic concurrency token + idempotency key sent to UpdatePreferences. */
export interface UpdatePreferencesMeta {
  expectedVersion: number;
  clientRequestId: string;
}

export interface PreferencesPushResult {
  version: number;
  /** Optional full UserPreferences appearance if the server echoes one back. */
  preferences?: AppearancePreferences;
}

/** Minimal transport adapter; a Connect client wires to Get/UpdatePreferences. */
export interface PreferencesTransport {
  pull?(): Promise<PreferencesEnvelope>;
  push(preferences: AppearancePreferences, meta: UpdatePreferencesMeta): Promise<PreferencesPushResult>;
}

export interface PendingPreferences {
  preferences: AppearancePreferences;
  /** Local queue revision (monotonic per edit; coalesces in-flight changes). */
  revision: number;
  updatedAt: number;
  /** Last server version observed; sent as UpdatePreferences.expected_version. */
  expectedVersion: number;
  /** Idempotency key (UUIDv7-like, [A-Za-z0-9_-]{1,64}); stable across retries. */
  clientRequestId: string;
}

export interface PreferencesSyncConflict {
  currentVersion: number | null;
  message: string;
}

export interface PreferencesConflictInfo {
  error: unknown;
  currentVersion: number | null;
  pending: PendingPreferences;
}

export interface PreferencesSyncStatus {
  pending: PendingPreferences | null;
  server: AppearancePreferences | null;
  version: number;
  syncing: boolean;
  lastSyncedAt: number | null;
  error: string | null;
  conflict: PreferencesSyncConflict | null;
  configured: boolean;
}

export interface PreferencesSyncResult {
  ok: boolean;
  pending: boolean;
  preferences: AppearancePreferences | null;
  version: number;
  error?: string;
  conflict?: boolean;
}

export interface PreferencesSyncOptions {
  storage?: SyncStorage | null;
  transport?: PreferencesTransport | null;
  autoFlush?: boolean;
  debounceMs?: number;
  now?: () => number;
  readLocal?: () => AppearancePreferences | null;
  onAdopt?: (preferences: AppearancePreferences) => void;
  /** Called when UpdatePreferences rejects with a version conflict. */
  onConflict?: (info: PreferencesConflictInfo) => void;
}

export interface PreferencesSyncController {
  readonly key: string;
  getPending(): PendingPreferences | null;
  getStatus(): PreferencesSyncStatus;
  setTransport(transport: PreferencesTransport | null): void;
  setOnAdopt(onAdopt: ((preferences: AppearancePreferences) => void) | null): void;
  setOnConflict(onConflict: ((info: PreferencesConflictInfo) => void) | null): void;
  setReadLocal(readLocal: (() => AppearancePreferences | null) | null): void;
  enqueue(preferences: unknown): void;
  flushPending(): Promise<PreferencesSyncResult>;
  sync(): Promise<PreferencesSyncResult>;
  dispose(): void;
}

export interface SyncStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

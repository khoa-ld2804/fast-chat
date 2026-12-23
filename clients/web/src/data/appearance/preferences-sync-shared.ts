/* Shared browser-scoped appearance sync controller and handler registration.
 * Resolves localStorage lazily on first access so importing this module stays
 * SSR-safe; exposes configure/set-handler helpers used by app bootstrap. */
import type { AppearancePreferences } from "../../core/appearance/preferences.ts";
import { createPreferencesSync } from "./preferences-sync-controller.ts";
import type {
  PreferencesConflictInfo,
  PreferencesSyncController,
  PreferencesTransport,
  SyncStorage,
} from "./preferences-sync-types.ts";

function browserStorage(): SyncStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

/* Shared browser controller used by the root engine and appearance controls. */
let sharedSync: PreferencesSyncController | null = null;
let adoptHandler: ((preferences: AppearancePreferences) => void) | null = null;
let conflictHandler: ((info: PreferencesConflictInfo) => void) | null = null;
let localReader: (() => AppearancePreferences | null) | null = null;

export function getPreferencesSync(): PreferencesSyncController {
  if (!sharedSync) {
    sharedSync = createPreferencesSync({
      storage: browserStorage(),
      autoFlush: true,
      onAdopt: (preferences) => adoptHandler?.(preferences),
      onConflict: (info) => conflictHandler?.(info),
    });
  }
  return sharedSync;
}

export function setPreferencesAdoptHandler(
  handler: ((preferences: AppearancePreferences) => void) | null,
): void {
  adoptHandler = handler;
  sharedSync?.setOnAdopt(handler ? (preferences) => handler(preferences) : null);
}

export function setPreferencesConflictHandler(
  handler: ((info: PreferencesConflictInfo) => void) | null,
): void {
  conflictHandler = handler;
  sharedSync?.setOnConflict(handler ? (info) => handler(info) : null);
}

export function setPreferencesLocalReader(
  reader: (() => AppearancePreferences | null) | null,
): void {
  localReader = reader;
  sharedSync?.setReadLocal(reader ? () => reader() : null);
}

export function configurePreferencesTransport(
  transport: PreferencesTransport | null,
): PreferencesSyncController {
  const sync = getPreferencesSync();
  sync.setOnAdopt(adoptHandler ? (preferences) => adoptHandler?.(preferences) : null);
  sync.setOnConflict(conflictHandler ? (info) => conflictHandler?.(info) : null);
  sync.setReadLocal(localReader ? () => localReader?.() ?? null : null);
  sync.setTransport(transport);
  if (transport) void sync.sync();
  return sync;
}

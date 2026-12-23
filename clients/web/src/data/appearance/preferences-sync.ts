/* Public facade for appearance preferences synchronization.
 * Re-exports stable types, controller creation, and shared browser helpers so
 * existing import paths remain unchanged; implementation lives in siblings.
 * Pure module (no Qwik/browser imports at top level) so Node tests drive it. */
export {
  PENDING_PREFERENCES_KEY,
  type PendingPreferences,
  type PreferencesConflictInfo,
  type PreferencesEnvelope,
  type PreferencesPushResult,
  type PreferencesSyncConflict,
  type PreferencesSyncController,
  type PreferencesSyncOptions,
  type PreferencesSyncResult,
  type PreferencesSyncStatus,
  type PreferencesTransport,
  type SyncStorage,
  type UpdatePreferencesMeta,
} from "./preferences-sync-types.ts";
export { createPreferencesSync } from "./preferences-sync-controller.ts";
export {
  configurePreferencesTransport,
  getPreferencesSync,
  setPreferencesAdoptHandler,
  setPreferencesConflictHandler,
  setPreferencesLocalReader,
} from "./preferences-sync-shared.ts";

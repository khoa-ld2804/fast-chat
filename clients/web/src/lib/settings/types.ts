/* Compatibility shim — pure domain in ~/core/settings, persistence in ~/data/settings. */
export type * from "../../core/settings/types";
export {
  DEFAULT_SETTINGS,
  DM_POLICY_OPTIONS,
  PRESENCE_LABELS,
  PRESENCE_OPTIONS,
} from "../../core/settings/types";
export { SETTINGS_EVENT, SETTINGS_STORAGE_KEY } from "../../data/settings/qwik";

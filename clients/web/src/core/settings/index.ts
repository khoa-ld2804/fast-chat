/* Pure per-user settings types, options, defaults and normalization. */
export type * from "./types";
export {
  DEFAULT_SETTINGS,
  DM_POLICY_OPTIONS,
  PRESENCE_LABELS,
  PRESENCE_OPTIONS,
} from "./types";
export {
  isDmPolicy,
  isPresenceStatus,
  normalizeHandle,
  normalizeSettings,
  parseSettings,
} from "./normalize";

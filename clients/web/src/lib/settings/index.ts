/* Per-user runtime settings (preview). Barrel keeps `~/lib/settings` stable. */
export type * from "../../core/settings/types";
export {
  DEFAULT_SETTINGS,
  DM_POLICY_OPTIONS,
  PRESENCE_LABELS,
  PRESENCE_OPTIONS,
} from "../../core/settings/types";
export { SETTINGS_EVENT, SETTINGS_STORAGE_KEY } from "../../data/settings/qwik";
export {
  isDmPolicy,
  isPresenceStatus,
  normalizeHandle,
  normalizeSettings,
  parseSettings,
} from "../../core/settings/normalize";
export {
  loadSettings,
  resetSettings,
  saveSettings,
  updateSettings,
  useSettings,
} from "../../data/settings/qwik";

/* Send strategy lives in product-safe ~/lib/send-strategy; re-exported here for preview callers. */
export {
  SEND_STRATEGIES,
  createSendStrategy,
  type SendKeyInput,
  type SendStrategy,
} from "../send-strategy";

/* Compatibility shim — pure domain in ~/core/appearance, persistence in ~/data/appearance. */
export * from "../core/appearance/design";
export {
  DESIGN_SETTINGS_EVENT,
  DESIGN_SETTINGS_KEY,
  applyDesignSettings,
  loadDesignSettings,
  saveDesignSettings,
  useSendMode,
} from "../data/appearance/design";

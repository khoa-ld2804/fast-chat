/* Compatibility shim — pure domain in ~/core/appearance, persistence in ~/data/appearance. */
export * from "../core/appearance/theme";
export {
  applyTheme,
  commitTheme,
  useThemeController,
  type ThemeController,
} from "../data/appearance/theme";

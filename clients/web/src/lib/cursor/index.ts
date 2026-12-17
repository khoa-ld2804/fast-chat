/* Cursor library barrel — keeps `~/lib/cursor` stable. */
export {
  CURSOR_STATES,
  CURSOR_SHAPES,
  CURSOR_SIZES,
  CURSOR_SETTINGS_KEY,
  CURSOR_SETTINGS_EVENT,
  DEFAULT_CURSOR_SETTINGS,
  isHexColor,
  normalizeCursorSettings,
  parseCursorSettings,
  loadCursorSettings,
  saveCursorSettings,
} from "./settings";
export type {
  CursorState,
  CursorShapeId,
  CursorSizeId,
  CursorColorMode,
  CursorSettings,
} from "./settings";
export {
  cursorSizePixels,
  CURSOR_FRAME_COUNT,
  cursorFramePixels,
  pathForSize,
} from "./geometry";
export {
  contrastRatio,
  previewCursorColors,
  resolveCursorThemeColors,
  resolveCursorColors,
} from "./colors";
export type { CursorColors, CursorContrast } from "./colors";
export { cursorSvgMarkup } from "./svg";
export { applyCursorSettings, clearCursorOverrides } from "./engine";

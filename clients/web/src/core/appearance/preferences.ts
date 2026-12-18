/* Unified appearance preferences DTO shared by local storage and remote sync.
 * Pure module: no Qwik/browser imports so Node tests can exercise it directly. */
import {
  normalizeDesignSettings,
  type DesignSettings,
} from "./design.ts";
import {
  DEFAULT_PALETTE,
  DEFAULT_THEME_MODE,
  isPaletteId,
  isThemeMode,
  type PaletteId,
  type ThemeMode,
} from "./theme.ts";

/** Flat wire shape for SessionService.GetPreferences / UpdatePreferences (camelCase JSON). */
export interface AppearancePreferences {
  palette: PaletteId;
  themeMode: ThemeMode;
  radius: DesignSettings["radius"];
  textDensity: number;
  messageLayout: DesignSettings["messageLayout"];
  bubbleStyleMine: DesignSettings["bubbleStyleMine"];
  bubbleStyleOther: DesignSettings["bubbleStyleOther"];
  fontSizeMessage: number;
  fontSizeUi: number;
  language: DesignSettings["language"];
  sendMode: DesignSettings["sendMode"];
  reduceMotion: boolean;
  showTimestamps: boolean;
}

/** UserPreferences server envelope: full appearance DTO + optimistic version. */
export interface PreferencesEnvelope {
  preferences: AppearancePreferences;
  version: number;
}

export interface AppearanceTheme {
  mode: ThemeMode;
  palette: PaletteId;
}

export function toAppearancePreferences(
  design: DesignSettings | Partial<DesignSettings>,
  theme: AppearanceTheme,
): AppearancePreferences {
  const normalized = normalizeDesignSettings(design);
  return {
    palette: isPaletteId(theme.palette) ? theme.palette : DEFAULT_PALETTE,
    themeMode: isThemeMode(theme.mode) ? theme.mode : DEFAULT_THEME_MODE,
    radius: normalized.radius,
    textDensity: normalized.textDensity,
    messageLayout: normalized.messageLayout,
    bubbleStyleMine: normalized.bubbleStyleMine,
    bubbleStyleOther: normalized.bubbleStyleOther,
    fontSizeMessage: normalized.fontSizeMessage,
    fontSizeUi: normalized.fontSizeUi,
    language: normalized.language,
    sendMode: normalized.sendMode,
    reduceMotion: normalized.reduceMotion,
    showTimestamps: normalized.showTimestamps,
  };
}

/** Validate/normalize a remote or stored DTO; invalid fields fall back safely. */
export function normalizeAppearancePreferences(raw: unknown): AppearancePreferences {
  const value =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const palette = typeof value.palette === "string" ? value.palette : null;
  const themeMode = typeof value.themeMode === "string" ? value.themeMode : null;
  const design = normalizeDesignSettings({
    radius: value.radius,
    // Legacy density presets migrate when the continuous field is absent.
    density: value.density,
    textDensity: value.textDensity,
    messageLayout: value.messageLayout,
    bubbleStyleMine: value.bubbleStyleMine,
    bubbleStyleOther: value.bubbleStyleOther,
    fontSizeMessage: value.fontSizeMessage,
    fontSizeUi: value.fontSizeUi,
    language: value.language,
    sendMode: value.sendMode,
    reduceMotion: value.reduceMotion,
    showTimestamps: value.showTimestamps,
  });
  return {
    palette: isPaletteId(palette) ? palette : DEFAULT_PALETTE,
    themeMode: isThemeMode(themeMode) ? themeMode : DEFAULT_THEME_MODE,
    radius: design.radius,
    textDensity: design.textDensity,
    messageLayout: design.messageLayout,
    bubbleStyleMine: design.bubbleStyleMine,
    bubbleStyleOther: design.bubbleStyleOther,
    fontSizeMessage: design.fontSizeMessage,
    fontSizeUi: design.fontSizeUi,
    language: design.language,
    sendMode: design.sendMode,
    reduceMotion: design.reduceMotion,
    showTimestamps: design.showTimestamps,
  };
}

/** Apply a DTO onto local design settings (used when adopting server prefs). */
export function designFromAppearancePreferences(dto: unknown): DesignSettings {
  return normalizeDesignSettings(normalizeAppearancePreferences(dto));
}

export function themeFromAppearancePreferences(dto: unknown): AppearanceTheme {
  const normalized = normalizeAppearancePreferences(dto);
  return { mode: normalized.themeMode, palette: normalized.palette };
}

export function appearancePreferencesEqual(
  a: AppearancePreferences | null | undefined,
  b: AppearancePreferences | null | undefined,
): boolean {
  if (!a || !b) return a === b;
  return (
    a.palette === b.palette &&
    a.themeMode === b.themeMode &&
    a.radius === b.radius &&
    a.textDensity === b.textDensity &&
    a.messageLayout === b.messageLayout &&
    a.bubbleStyleMine === b.bubbleStyleMine &&
    a.bubbleStyleOther === b.bubbleStyleOther &&
    a.fontSizeMessage === b.fontSizeMessage &&
    a.fontSizeUi === b.fontSizeUi &&
    a.language === b.language &&
    a.sendMode === b.sendMode &&
    a.reduceMotion === b.reduceMotion &&
    a.showTimestamps === b.showTimestamps
  );
}

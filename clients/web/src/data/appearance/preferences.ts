/* Browser glue between the lightweight local cache and the queued remote sync. */
import { isBrowser } from "@qwik.dev/core";
import type { DesignSettings } from "~/core/appearance/design";
import {
  DEFAULT_PALETTE,
  DEFAULT_THEME_MODE,
  THEME_MODE_KEY,
  THEME_PALETTE_KEY,
  isPaletteId,
  isThemeMode,
  type PaletteId,
  type ThemeMode,
} from "~/core/appearance/theme";
import {
  designFromAppearancePreferences,
  normalizeAppearancePreferences,
  themeFromAppearancePreferences,
  toAppearancePreferences,
  type AppearancePreferences,
  type AppearanceTheme,
} from "~/core/appearance/preferences";
import { withFadeTransition } from "~/lib/view-transition";
import {
  DESIGN_SETTINGS_EVENT,
  DESIGN_SETTINGS_KEY,
  applyDesignSettings,
  loadDesignSettings,
  saveDesignSettings,
} from "./design";
import {
  getPreferencesSync,
  setPreferencesAdoptHandler,
  setPreferencesLocalReader,
} from "./preferences-sync";
import { applyTheme, commitTheme } from "./theme";

/** Read the cached theme (localStorage), defaulting to SSR-safe values. */
export function readThemePreferences(): AppearanceTheme {
  if (!isBrowser) return { mode: DEFAULT_THEME_MODE, palette: DEFAULT_PALETTE };
  try {
    const mode = localStorage.getItem(THEME_MODE_KEY);
    const palette = localStorage.getItem(THEME_PALETTE_KEY);
    return {
      mode: isThemeMode(mode) ? mode : DEFAULT_THEME_MODE,
      palette: isPaletteId(palette) ? palette : DEFAULT_PALETTE,
    };
  } catch {
    return { mode: DEFAULT_THEME_MODE, palette: DEFAULT_PALETTE };
  }
}

/** Snapshot of all cached appearance preferences (design + theme). */
export function readAppearancePreferences(): AppearancePreferences {
  return toAppearancePreferences(loadDesignSettings(), readThemePreferences());
}

/** Queue the latest cached snapshot for lightweight remote sync. */
export function enqueueCurrentAppearance(): void {
  if (!isBrowser) return;
  getPreferencesSync().enqueue(readAppearancePreferences());
}

/** Save design fields locally (instant apply) and queue remote sync. */
export function applyDesignAndSync(design: DesignSettings | Partial<DesignSettings>): void {
  saveDesignSettings(design);
  enqueueCurrentAppearance();
}

/** Save theme mode/palette locally (instant apply) and queue remote sync. */
export function applyThemeAndSync(mode: ThemeMode, palette: PaletteId): void {
  commitTheme(mode, palette);
  enqueueCurrentAppearance();
}

/** Adopt validated remote preferences into the local cache + live DOM. */
export function adoptAppearancePreferences(dto: unknown): AppearancePreferences {
  const normalized = normalizeAppearancePreferences(dto);
  const design = designFromAppearancePreferences(normalized);
  const theme = themeFromAppearancePreferences(normalized);
  // Apply design + theme inside one fade so the two ViewTransitions never overlap.
  withFadeTransition(() => {
    applyDesignSettings(design);
    applyTheme(theme.mode, theme.palette);
    try {
      localStorage.setItem(DESIGN_SETTINGS_KEY, JSON.stringify(design));
      localStorage.setItem(THEME_MODE_KEY, theme.mode);
      localStorage.setItem(THEME_PALETTE_KEY, theme.palette);
    } catch {
      /* Storage can be unavailable; the adopted values still apply live. */
    }
    window.dispatchEvent(
      new CustomEvent<DesignSettings>(DESIGN_SETTINGS_EVENT, { detail: design }),
    );
  });
  return toAppearancePreferences(design, theme);
}

/** Wire the shared sync controller to the browser cache (idempotent). */
export function initAppearancePreferencesSync(): void {
  if (!isBrowser) return;
  setPreferencesAdoptHandler(adoptAppearancePreferences);
  setPreferencesLocalReader(readAppearancePreferences);
  getPreferencesSync();
}

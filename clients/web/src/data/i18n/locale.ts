/* Locale preference bridge to persisted design settings (`chat.design`). */
import { isBrowser } from "@qwik.dev/core";
import {
  DESIGN_SETTINGS_EVENT,
  DESIGN_SETTINGS_KEY,
  loadDesignSettings,
  saveDesignSettings,
} from "~/data/appearance/design";
import {
  DEFAULT_LOCALE,
  normalizeLocale,
  type LocaleId,
} from "~/core/i18n/locales";

export { DESIGN_SETTINGS_EVENT, DESIGN_SETTINGS_KEY };

/** Reads the persisted interface language (SSR defaults to English). */
export function readLocalePreference(): LocaleId {
  if (!isBrowser) return DEFAULT_LOCALE;
  return normalizeLocale(loadDesignSettings().language);
}

/**
 * Writes the language into the shared `chat.design` payload without touching
 * sibling design fields. `saveDesignSettings` applies `<html lang>`, emits
 * DESIGN_SETTINGS_EVENT and persists storage, so no duplicate store is needed.
 */
export function persistLocale(locale: unknown): LocaleId {
  const next = normalizeLocale(locale);
  if (!isBrowser) return next;
  saveDesignSettings({ ...loadDesignSettings(), language: next });
  return next;
}

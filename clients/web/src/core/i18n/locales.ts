/* Locale registry shared by web (and mirrored by the Rune client contract). */

export const LOCALE_IDS = ["en", "vi", "ja", "es", "fr", "zh"] as const;

/** Closed set matching `LanguageId` in `~/core/appearance/design` without importing it. */
export type LocaleId = (typeof LOCALE_IDS)[number];

export interface LocaleOption {
  id: LocaleId;
  /** Native language name shown in pickers. */
  label: string;
  englishLabel: string;
  /** BCP 47 tag handed to Intl formatters. */
  tag: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { id: "en", label: "English", englishLabel: "English", tag: "en-US" },
  { id: "vi", label: "Tiếng Việt", englishLabel: "Vietnamese", tag: "vi-VN" },
  { id: "ja", label: "日本語", englishLabel: "Japanese", tag: "ja-JP" },
  { id: "es", label: "Español", englishLabel: "Spanish", tag: "es-ES" },
  { id: "fr", label: "Français", englishLabel: "French", tag: "fr-FR" },
  {
    id: "zh",
    label: "简体中文",
    englishLabel: "Chinese (Simplified)",
    tag: "zh-CN",
  },
];

export const DEFAULT_LOCALE: LocaleId = "en";

export function isLocaleId(value: unknown): value is LocaleId {
  return (
    typeof value === "string" &&
    (LOCALE_IDS as readonly string[]).includes(value)
  );
}

/** Coerces unknown persisted or user input to a supported locale (defaults to English). */
export function normalizeLocale(value: unknown): LocaleId {
  return isLocaleId(value) ? value : DEFAULT_LOCALE;
}

export function localeTag(locale: unknown): string {
  const id = normalizeLocale(locale);
  return LOCALE_OPTIONS.find((option) => option.id === id)?.tag ?? "en-US";
}

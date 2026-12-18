/* Pure translation lookup: interpolation, fallback to English, typed keys. */
import { en, type TranslationDictionary, type TranslationKey } from "./en.ts";
import { es } from "./es.ts";
import { fr } from "./fr.ts";
import { ja } from "./ja.ts";
import { normalizeLocale, type LocaleId } from "./locales.ts";
import { vi } from "./vi.ts";
import { zh } from "./zh.ts";

export type { TranslationDictionary, TranslationKey };

export { en, es, fr, ja, vi, zh };

export const DICTIONARIES: Record<LocaleId, TranslationDictionary> = {
  en,
  vi,
  ja,
  es,
  fr,
  zh,
};

export type TranslationParams = Record<string, string | number>;
export type MessageKey = TranslationKey | (string & {});
export type Translate = (key: MessageKey, params?: TranslationParams) => string;

export interface PluralForms {
  one: MessageKey;
  other: MessageKey;
  zero?: MessageKey;
}

export function getDictionary(locale: unknown): TranslationDictionary {
  return DICTIONARIES[normalizeLocale(locale)];
}

/** Every key defined by the English source dictionary. */
export const TRANSLATION_KEYS = Object.keys(en) as readonly TranslationKey[];

export function hasTranslation(locale: unknown, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(getDictionary(locale), key);
}

/** Returns keys where `locale` has no own entry (untranslated/missing). */
export function missingTranslationKeys(locale: unknown): string[] {
  const dictionary = getDictionary(locale) as Record<
    string,
    string | undefined
  >;
  return TRANSLATION_KEYS.filter(
    (key) =>
      typeof dictionary[key] !== "string" || dictionary[key]!.trim() === "",
  );
}

/** Fills `{name}` placeholders from params; unknown placeholders stay literal. */
export function interpolate(
  template: string,
  params?: TranslationParams,
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Looks up `key` for `locale`, falling back to English and then the key itself.
 * Pure and SSR-safe: no DOM, storage or global mutable state.
 */
export function translate(
  locale: unknown,
  key: MessageKey,
  params?: TranslationParams,
): string {
  const dictionary = getDictionary(locale) as Record<
    string,
    string | undefined
  >;
  const english = en as Record<string, string | undefined>;
  const template =
    (typeof dictionary[key] === "string" ? dictionary[key] : undefined) ??
    (typeof english[key] === "string" ? english[key] : undefined) ??
    String(key);
  return interpolate(template, params);
}

/** Bound translator carrying a fixed locale. */
export function translator(locale: unknown): Translate {
  const resolved = normalizeLocale(locale);
  return (key, params) => translate(resolved, key, params);
}

/**
 * Simple English-aware plural lookup: chooses the `.one`, `.other` or optional
 * `.zero` key according to `Intl.PluralRules`, then interpolates `{count}`.
 */
export function translatePlural(
  locale: unknown,
  count: number,
  forms: PluralForms,
  params?: TranslationParams,
): string {
  const category = pluralCategory(locale, count);
  const key =
    count === 0 && forms.zero
      ? forms.zero
      : category === "one"
        ? forms.one
        : forms.other;
  return translate(locale, key, { ...params, count });
}

let pluralRulesCache: Map<string, Intl.PluralRules> | null = null;

/** Plural category for a count, with a minimal English fallback when Intl is absent. */
export function pluralCategory(
  locale: unknown,
  count: number,
): Intl.LDMLPluralRule {
  const resolved = normalizeLocale(locale);
  const tag = resolved === "en" ? "en-US" : resolved;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.PluralRules === "function") {
      pluralRulesCache ??= new Map();
      let rules = pluralRulesCache.get(tag);
      if (!rules) {
        rules = new Intl.PluralRules(tag);
        pluralRulesCache.set(tag, rules);
      }
      return rules.select(count);
    }
  } catch {
    /* Fall through to the simple English rule. */
  }
  return count === 1 ? "one" : "other";
}

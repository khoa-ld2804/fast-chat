/* Pure i18n tests via Node's built-in runner (native TS stripping). */
import assert from "node:assert/strict";
import test from "node:test";
import type { LanguageId } from "../../appearance/design.ts";
import {
  DEFAULT_LOCALE,
  DICTIONARIES,
  LOCALE_IDS,
  LOCALE_OPTIONS,
  TRANSLATION_KEYS,
  formatCompactNumber,
  formatDateTime,
  formatList,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  getDictionary,
  hasTranslation,
  interpolate,
  isLocaleId,
  localeTag,
  missingTranslationKeys,
  normalizeLocale,
  pluralCategory,
  translate,
  translatePlural,
  translator,
  type LocaleId,
} from "../index.ts";

const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(value: string): string[] {
  return [...value.matchAll(PLACEHOLDER)].map((match) => match[1]!).sort();
}

test("locale registry mirrors the appearance language union", () => {
  assert.deepEqual([...LOCALE_IDS], ["en", "vi", "ja", "es", "fr", "zh"]);
  assert.equal(DEFAULT_LOCALE, "en");
  assert.equal(LOCALE_OPTIONS.length, LOCALE_IDS.length);
  assert.equal(LOCALE_OPTIONS[0]?.label, "English");
  assert.equal(LOCALE_OPTIONS[1]?.label, "Tiếng Việt");
  assert.equal(
    new Set(LOCALE_OPTIONS.map((option) => option.tag)).size,
    LOCALE_IDS.length,
  );

  // Compile-time compatibility with core/appearance/design.ts `LanguageId`.
  const toLanguage = (locale: LocaleId): LanguageId => locale;
  const toLocale = (language: LanguageId): LocaleId => language;
  for (const id of LOCALE_IDS) {
    assert.equal(toLanguage(id), id);
    assert.equal(toLocale(id), id);
  }
});

test("guards and normalization reject unsupported locales", () => {
  for (const id of LOCALE_IDS) {
    assert.equal(isLocaleId(id), true);
    assert.equal(normalizeLocale(id), id);
  }
  for (const value of ["EN", "de", "pt-BR", "", null, undefined, 42, ["en"]]) {
    assert.equal(isLocaleId(value), false);
    assert.equal(normalizeLocale(value), "en");
  }
  assert.equal(localeTag("vi"), "vi-VN");
  assert.equal(localeTag("unsupported"), "en-US");
});

test("every locale ships the complete key set with placeholders intact", () => {
  const englishKeys = [...TRANSLATION_KEYS].sort();
  assert.ok(englishKeys.length > 150, "expected a substantive dictionary");

  for (const locale of LOCALE_IDS) {
    const dictionary = getDictionary(locale) as Record<string, string>;
    assert.deepEqual(
      Object.keys(dictionary).sort(),
      englishKeys,
      `${locale} key parity`,
    );
    assert.deepEqual(
      missingTranslationKeys(locale),
      [],
      `${locale} has no gaps`,
    );
    assert.equal(hasTranslation(locale, "documents.title"), true);
    assert.equal(hasTranslation(locale, "no.such.key"), false);

    for (const key of englishKeys) {
      const value = dictionary[key];
      assert.equal(typeof value, "string", `${locale}.${key} is a string`);
      assert.ok(value.trim().length > 0, `${locale}.${key} is non-empty`);
      const source = (DICTIONARIES.en as Record<string, string>)[key]!;
      assert.deepEqual(
        placeholders(value),
        placeholders(source),
        `${locale}.${key} keeps interpolation placeholders`,
      );
    }
  }
});

test("translations are real localizations, not English copies", () => {
  assert.equal(translate("en", "documents.emptyTitle"), "Nothing written yet");
  assert.equal(
    translate("vi", "documents.emptyTitle"),
    "Chưa viết nội dung nào",
  );
  assert.equal(
    translate("ja", "documents.emptyTitle"),
    "まだ何も書かれていません",
  );
  assert.equal(
    translate("es", "documents.emptyTitle"),
    "Todavía no hay nada escrito",
  );
  assert.equal(
    translate("fr", "documents.emptyTitle"),
    "Rien n’est encore écrit",
  );
  assert.equal(translate("zh", "documents.emptyTitle"), "还没有内容");
  assert.equal(translate("ja", "nav.forum"), "フォーラム");
  assert.equal(translate("fr", "settings.theme"), "Thème");
  assert.equal(translate("vi", "stickers.tabStickers"), "Nhãn dán");
});

test("missing keys and unknown locales fall back safely", () => {
  assert.equal(translate("de" as LocaleId, "nav.settings"), "Settings");
  assert.equal(translate(null, "common.send"), "Send");
  assert.equal(translate("vi", "does.not.exist"), "does.not.exist");
  assert.equal(translate("vi", "__proto__"), "__proto__");
  assert.equal(translate("vi", "toString"), "toString");
  assert.equal(translate("en", "constructor"), "constructor");
});

test("interpolation fills provided params and leaves gaps literal", () => {
  assert.equal(
    interpolate("Hello {name}, {count} new", { name: "Mina", count: 3 }),
    "Hello Mina, 3 new",
  );
  assert.equal(interpolate("Hello {name}", {}), "Hello {name}");
  assert.equal(interpolate("Plain", { name: "x" }), "Plain");
  assert.equal(interpolate("Repeated {x} {x}", { x: 1 }), "Repeated 1 1");
  assert.equal(
    translate("vi", "chat.replyingTo", { name: "Mina" }),
    "Đang trả lời Mina",
  );
  assert.equal(
    translate("ja", "documents.editedBy", { name: "Hana", time: "2h ago" }),
    "Hana が編集 · 2h ago",
  );
  assert.equal(
    translate("fr", "auth.continueWith", { provider: "Google" }),
    "Continuer avec Google",
  );
});

test("bound translator and plural selection follow locale rules", () => {
  const vi = translator("vi");
  const en = translator("en");
  assert.equal(vi("common.cancel"), "Hủy");
  assert.equal(en("members.count.other", { count: 4 }), "4 members");

  assert.equal(pluralCategory("en", 1), "one");
  assert.equal(pluralCategory("en", 2), "other");
  assert.equal(pluralCategory("vi", 1), "other");
  assert.equal(pluralCategory("fr", 0), "one");

  const forms = {
    one: "messages.unread.one",
    other: "messages.unread.other",
  } as const;
  assert.equal(translatePlural("en", 1, forms), "1 unread message");
  assert.equal(translatePlural("en", 5, forms), "5 unread messages");
  assert.equal(translatePlural("vi", 5, forms), "5 tin nhắn chưa đọc");
  assert.equal(
    translatePlural(
      "en",
      0,
      { ...forms, zero: "forum.noComments" },
      { count: 0 },
    ),
    "No comments yet",
  );
});

test("number, relative time, date, list and compact formatters", () => {
  assert.equal(
    formatNumber("en", 123456.78, { maximumFractionDigits: 1 }),
    "123,456.8",
  );
  assert.equal(formatPercent("en", 0.42), "42%");
  assert.equal(formatCompactNumber("en", 1200), "1.2K");
  assert.equal(formatRelativeTime("en", -2, "minute"), "2 minutes ago");
  assert.equal(formatRelativeTime("ja", 1, "day"), "1 日後");
  assert.equal(
    formatDateTime("en", Date.UTC(2026, 11, 18, 14, 30), {
      dateStyle: "medium",
      timeZone: "UTC",
    }),
    "Dec 18, 2026",
  );
  assert.equal(
    formatList("en", ["Design", "Product", "Quality"]),
    "Design, Product, and Quality",
  );
  assert.equal(formatList("en", []), "");
  assert.equal(formatList("en", ["Solo"]), "Solo");
  assert.equal(formatNumber("en", Number.NaN), "NaN");
  assert.equal(formatDateTime("en", Number.NaN), "");
});

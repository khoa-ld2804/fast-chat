//! Locale dictionaries, fallback and formatter tests.

use super::*;

#[test]
fn locales_dictionaries_and_fallback() {
    assert_eq!(LOCALE_IDS, ["en", "vi", "ja", "es", "fr", "zh"]);
    assert_eq!(LOCALE_OPTIONS.len(), 6);
    assert_eq!(LOCALE_OPTIONS[0].label, "English");
    assert_eq!(LOCALE_OPTIONS[1].label, "Tiếng Việt");
    assert_eq!(LOCALE_OPTIONS[5].label, "简体中文");
    assert_eq!(LanguageId::default(), LanguageId::En);
    assert_eq!(LanguageId::normalize("xx"), LanguageId::En);
    assert_eq!(LanguageId::normalize("fr"), LanguageId::Fr);
    assert_eq!(LanguageId::Fr.tag(), "fr-FR");
    assert!(is_locale_id("zh"));
    assert!(!is_locale_id("de"));

    for locale in LanguageId::ALL {
        assert_eq!(dictionary(locale).len(), TRANSLATION_KEYS.len());
        assert_eq!(translation_keys().len(), 545);
        assert!(missing_translation_keys(locale).is_empty(), "{locale:?}");
        assert!(has_translation(locale, "settings.title"));
        assert!(!has_translation(locale, "settings.missing"));
        assert_eq!(translate(locale, "__missing.key__", &[]), "__missing.key__");
    }

    assert_eq!(t(LanguageId::En, "settings.title"), "Settings");
    assert_eq!(t(LanguageId::Vi, "settings.title"), "Cài đặt");
    assert_eq!(t(LanguageId::Ja, "settings.title"), "設定");
    assert_eq!(t(LanguageId::Es, "settings.title"), "Ajustes");
    assert_eq!(t(LanguageId::Fr, "settings.title"), "Paramètres");
    assert_eq!(t(LanguageId::Zh, "settings.title"), "设置");
    assert_eq!(
        translate(LanguageId::En, "settings.noResults", &[("query", "theme")]),
        "No settings match “theme”."
    );
    assert_eq!(
        interpolate("Hi {name}, {unknown}!", &[("name", "Mai")]),
        "Hi Mai, {unknown}!"
    );
    let bound = translator(LanguageId::Vi);
    assert_eq!(bound("settings.saved", &[]), "Đã lưu cài đặt");

    assert_eq!(plural_category(LanguageId::En, 1), PluralCategory::One);
    assert_eq!(plural_category(LanguageId::En, 0), PluralCategory::Other);
    assert_eq!(plural_category(LanguageId::Fr, 0), PluralCategory::One);
    assert_eq!(plural_category(LanguageId::Ja, 1), PluralCategory::Other);
    let forms = PluralForms {
        one: "messages.unread.one",
        other: "messages.unread.other",
        zero: Some("forum.noComments"),
    };
    assert_eq!(
        translate_plural(LanguageId::En, 1, &forms, &[]),
        "1 unread message"
    );
    assert_eq!(
        translate_plural(LanguageId::En, 3, &forms, &[]),
        "3 unread messages"
    );
    assert_eq!(
        translate_plural(LanguageId::En, 0, &forms, &[]),
        "No comments yet"
    );
}

#[test]
fn locale_formatters() {
    assert_eq!(format_number(LanguageId::En, 123_456.78, 1), "123,456.8");
    assert_eq!(format_number(LanguageId::Vi, 123_456.78, 1), "123.456,8");
    assert_eq!(format_number(LanguageId::Es, 123_456.78, 1), "123.456,8");
    assert_eq!(
        format_number(LanguageId::Fr, 123_456.78, 1),
        "123\u{202f}456,8"
    );
    assert_eq!(format_percent(LanguageId::En, 0.42, false), "42%");
    assert_eq!(format_percent(LanguageId::Es, 0.42, false), "42\u{00a0}%");
    assert_eq!(format_percent(LanguageId::Vi, 42.0, true), "42%");
    assert_eq!(format_compact_number(LanguageId::En, 1200.0), "1.2K");
    assert_eq!(
        format_compact_number(LanguageId::Es, 1200.0),
        "1,2\u{00a0}mil"
    );
    assert_eq!(
        format_compact_number(LanguageId::Vi, 1200.0),
        "1,2\u{00a0}N"
    );
    assert_eq!(format_compact_number(LanguageId::Ja, 1200.0), "1,200");
    assert_eq!(
        format_relative_time(LanguageId::En, -2, RelativeTimeUnit::Minute),
        "2 minutes ago"
    );
    assert_eq!(
        format_relative_time(LanguageId::En, 1, RelativeTimeUnit::Day),
        "in 1 day"
    );
    assert_eq!(
        format_relative_time(LanguageId::Ja, 1, RelativeTimeUnit::Day),
        "1 日後"
    );
    assert_eq!(
        format_relative_time(LanguageId::Fr, -2, RelativeTimeUnit::Minute),
        "il y a 2 minutes"
    );
    assert_eq!(
        format_list(
            LanguageId::En,
            &["Design".into(), "Product".into(), "Quality".into()]
        ),
        "Design, Product, and Quality"
    );
    assert_eq!(
        format_list(LanguageId::Ja, &["Design".into(), "Product".into()]),
        "Design、Product"
    );
    assert_eq!(
        format_date_time(LanguageId::En, 1_797_604_200, 0),
        "Dec 18, 2026, 2:30 PM"
    );
    assert_eq!(
        format_date_time(LanguageId::Zh, 1_797_604_200, 0),
        "2026年12月18日 14:30"
    );
    assert_eq!(
        format_date_time(LanguageId::Ja, 1_797_604_200, 0),
        "2026/12/18 14:30"
    );
}

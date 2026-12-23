//! Shared i18n accessor for forum/docs views.
//!
//! Reuses the `chat-settings` locale catalogs and `translate` helper (six
//! locales: en/vi/ja/es/fr/zh). Public view/API signatures are unchanged and
//! default to English (`LanguageId::En`); hosts switch the active locale with
//! [`set_language`] after loading synced appearance preferences.

use std::sync::atomic::{AtomicU8, Ordering};

pub use chat_settings::LanguageId;

static CURRENT_LANGUAGE: AtomicU8 = AtomicU8::new(0);

fn index(lang: LanguageId) -> u8 {
    match lang {
        LanguageId::En => 0,
        LanguageId::Vi => 1,
        LanguageId::Ja => 2,
        LanguageId::Es => 3,
        LanguageId::Fr => 4,
        LanguageId::Zh => 5,
    }
}

fn from_index(value: u8) -> LanguageId {
    match value {
        1 => LanguageId::Vi,
        2 => LanguageId::Ja,
        3 => LanguageId::Es,
        4 => LanguageId::Fr,
        5 => LanguageId::Zh,
        _ => LanguageId::En,
    }
}

/// Active locale for forum/docs views (defaults to English).
pub fn language() -> LanguageId {
    from_index(CURRENT_LANGUAGE.load(Ordering::Relaxed))
}

/// Switch the active locale for forum/docs views.
pub fn set_language(lang: LanguageId) {
    CURRENT_LANGUAGE.store(index(lang), Ordering::Relaxed);
}

/// Translate `key` in the active locale (English fallback, literal-key fallback).
pub fn t(key: &str) -> String {
    t_in(language(), key)
}

/// Translate `key` with `{name}` interpolation in the active locale.
pub fn tr(key: &str, params: &[(&str, &str)]) -> String {
    tr_in(language(), key, params)
}

/// Deterministic translation in an explicit locale (for tests/hosts).
pub fn t_in(lang: LanguageId, key: &str) -> String {
    chat_settings::translate(lang, key, &[])
}

/// Deterministic interpolation in an explicit locale (for tests/hosts).
pub fn tr_in(lang: LanguageId, key: &str, params: &[(&str, &str)]) -> String {
    chat_settings::translate(lang, key, params)
}

/// Count-aware comment label (`forum.comment.one` / `.other`).
pub fn comments_count_in(lang: LanguageId, count: u32) -> String {
    let count_text = count.to_string();
    let key = if count == 1 {
        "forum.comment.one"
    } else {
        "forum.comment.other"
    };
    tr_in(lang, key, &[("count", &count_text)])
}

pub fn comments_count(count: u32) -> String {
    comments_count_in(language(), count)
}

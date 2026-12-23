//! Embedded translation dictionaries, lookup and plural selection.

use std::collections::HashMap;
use std::sync::LazyLock;

use super::locale::LanguageId;

type Dictionary = HashMap<String, String>;

fn load(source: &'static str) -> Dictionary {
    serde_json::from_str(source).expect("embedded locale dictionary is valid JSON")
}

static EN: LazyLock<Dictionary> = LazyLock::new(|| load(include_str!("data/en.json")));
static VI: LazyLock<Dictionary> = LazyLock::new(|| load(include_str!("data/vi.json")));
static JA: LazyLock<Dictionary> = LazyLock::new(|| load(include_str!("data/ja.json")));
static ES: LazyLock<Dictionary> = LazyLock::new(|| load(include_str!("data/es.json")));
static FR: LazyLock<Dictionary> = LazyLock::new(|| load(include_str!("data/fr.json")));
static ZH: LazyLock<Dictionary> = LazyLock::new(|| load(include_str!("data/zh.json")));

/// Full dictionary for a resolved locale.
pub fn dictionary(locale: LanguageId) -> &'static Dictionary {
    match locale {
        LanguageId::En => &EN,
        LanguageId::Vi => &VI,
        LanguageId::Ja => &JA,
        LanguageId::Es => &ES,
        LanguageId::Fr => &FR,
        LanguageId::Zh => &ZH,
    }
}

/// Every translation key defined by the English source dictionary.
pub static TRANSLATION_KEYS: LazyLock<Vec<String>> = LazyLock::new(|| {
    let mut keys: Vec<String> = EN.keys().cloned().collect();
    keys.sort();
    keys
});

pub fn translation_keys() -> &'static [String] {
    &TRANSLATION_KEYS
}

pub fn has_translation(locale: LanguageId, key: &str) -> bool {
    dictionary(locale).contains_key(key)
}

/// Keys missing or blank in `locale` relative to the English source.
pub fn missing_translation_keys(locale: LanguageId) -> Vec<&'static str> {
    let dict = dictionary(locale);
    TRANSLATION_KEYS
        .iter()
        .filter(|key| {
            dict.get(key.as_str())
                .map(|v| v.trim().is_empty())
                .unwrap_or(true)
        })
        .map(String::as_str)
        .collect()
}

/// Fill `{name}` placeholders; unknown placeholders stay literal.
pub fn interpolate(template: &str, params: &[(&str, &str)]) -> String {
    if params.is_empty() {
        return template.to_owned();
    }
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let Some(close) = after.find('}') else {
            out.push_str(&rest[open..]);
            return out;
        };
        let name = &after[..close];
        if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            match params.iter().find(|(key, _)| *key == name) {
                Some((_, value)) => out.push_str(value),
                None => {
                    out.push('{');
                    out.push_str(name);
                    out.push('}');
                }
            }
            rest = &after[close + 1..];
        } else {
            out.push('{');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// Locale lookup with English fallback, then literal key fallback.
pub fn translate(locale: LanguageId, key: &str, params: &[(&str, &str)]) -> String {
    let dictionary = dictionary(locale);
    let template = dictionary
        .get(key)
        .or_else(|| EN.get(key))
        .map(String::as_str)
        .unwrap_or(key);
    interpolate(template, params)
}

/// Convenience lookup without interpolation parameters.
pub fn t(locale: LanguageId, key: &str) -> String {
    translate(locale, key, &[])
}

/// Bound translator carrying a fixed locale.
pub fn translator(locale: LanguageId) -> impl Fn(&str, &[(&str, &str)]) -> String {
    move |key, params| translate(locale, key, params)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PluralCategory {
    One,
    Other,
}

/// Minimal Intl-like plural rules for the six supported locales.
pub fn plural_category(locale: LanguageId, count: i64) -> PluralCategory {
    let one = match locale {
        LanguageId::En | LanguageId::Es => count == 1,
        LanguageId::Fr => count == 0 || count == 1,
        LanguageId::Vi | LanguageId::Ja | LanguageId::Zh => false,
    };
    if one {
        PluralCategory::One
    } else {
        PluralCategory::Other
    }
}

pub struct PluralForms {
    pub one: &'static str,
    pub other: &'static str,
    pub zero: Option<&'static str>,
}

/// Choose zero/one/other key by plural category, then interpolate (`count` is
/// always provided).
pub fn translate_plural(
    locale: LanguageId,
    count: i64,
    forms: &PluralForms,
    params: &[(&str, &str)],
) -> String {
    let key = if count == 0 && forms.zero.is_some() {
        forms.zero.unwrap_or(forms.other)
    } else if matches!(plural_category(locale, count), PluralCategory::One) {
        forms.one
    } else {
        forms.other
    };
    let count_text = count.to_string();
    let mut all: Vec<(&str, &str)> = params.to_vec();
    all.push(("count", &count_text));
    translate(locale, key, &all)
}

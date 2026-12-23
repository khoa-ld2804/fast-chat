//! Locale registry, translation dictionaries and locale-aware formatters.
//!
//! Mirrors `clients/web/src/core/i18n/**`: six locales (`en`, `vi`, `ja`,
//! `es`, `fr`, `zh`), the full web dictionaries plus native settings keys
//! embedded as JSON,
//! English fallback + literal-key fallback, `{name}` interpolation and the
//! deterministic number/percent/compact/relative/list/date formatters.

mod dictionary;
mod format;
mod locale;

pub use dictionary::*;
pub use format::*;
pub use locale::*;

//! Chat Design System semantic tokens for Rune.
//!
//! Values mirror `clients/web/src/styles/palettes.css` and `notebook.css`
//! (surface, border, text, accent, status, bubble, focus). Palettes:
//! Discord (default), Slack, Linear, Mono, Notebook; each with light/dark.
//! Raw hex literals live only in this module (token-only UI rule); feature
//! components consume [`ChatTokens`] + [`scale`] constants.

mod palette;
mod resolved;
mod tokens;
mod typography;

#[cfg(test)]
mod tests;

pub use palette::{Palette, ThemeMode};
pub use tokens::ChatTokens;
pub use typography::{scale, type_, type_styles};

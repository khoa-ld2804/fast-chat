//! Rune UI foundation for Fast Chat (desktop + mobile from one codebase).
//!
//! - [`theme`] — Chat Design System semantic tokens (5 palettes × light/dark)
//!   mirroring `clients/web/src/styles/{palettes,notebook}.css`.
//! - [`kit`] — token-driven component library mirroring web/Penpot masters.
//! - [`primitives`] — legacy token-only Rune elements still used by screens
//!   that have not migrated to [`kit`] yet.
//! - [`shell`] — shared shell navigation enums ([`Screen`], [`ConnectionState`]).
//!
//! The binary lives at the workspace root (`src/main.rs`).

pub mod icons;
pub mod kit;
pub mod primitives;
pub mod shell;
pub mod theme;

pub use shell::{ConnectionState, Screen};
pub use theme::{ChatTokens, Palette, ThemeMode, scale, type_};

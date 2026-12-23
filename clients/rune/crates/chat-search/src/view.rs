//! Rune search screen/overlay view composed from the `chat_ui::kit` component
//! library and semantic tokens.
//!
//! Desktop (`>= COMPACT_BREAKPOINT`) renders a centered palette card over the
//! dimmed surface inset; mobile renders a full-screen search screen with a
//! safe-area-aware header and touch targets. Both share the same header input,
//! scope chips, mode/date/attachment filter chips, active filter chips,
//! status banners, highlighted result list, load-more footer and recent
//! searches.
//!
//! Integration implements [`SearchHost`] on its app state (often delegating to
//! a `SearchState` field and returning its current theme tokens), embeds
//! `view::<MyState>(&state, cx)` when `state.search().is_open()`, and drains
//! `state.search_mut().take_effects()` each frame for `SearchWorker`/RPC/jump.

mod chips;
mod host;
mod keys;
mod recent;
mod results;
mod shell;

pub use host::SearchHost;
pub use keys::handle_key_event;
pub use shell::view;

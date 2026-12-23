//! Host state contract for embedding the search view.

use chat_ui::theme::{ChatTokens, Palette, ThemeMode};

use crate::controller::SearchState;

/// Host state contract so the search view can attach actions to any app
/// state without owning the shell. Implementors usually hold one
/// [`SearchState`] and their current theme palette/mode.
pub trait SearchHost {
    fn search(&self) -> &SearchState;
    fn search_mut(&mut self) -> &mut SearchState;

    /// Resolve the host's current Chat tokens for `system_dark`.
    fn search_tokens(&self, system_dark: bool) -> ChatTokens;
}

impl SearchHost for SearchState {
    fn search(&self) -> &SearchState {
        self
    }

    fn search_mut(&mut self) -> &mut SearchState {
        self
    }

    fn search_tokens(&self, system_dark: bool) -> ChatTokens {
        ChatTokens::resolve(Palette::default(), ThemeMode::default(), system_dark)
    }
}

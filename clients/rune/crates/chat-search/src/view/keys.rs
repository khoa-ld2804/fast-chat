//! Keyboard semantics shared by the desktop and compact search views.

use rune::{Key, KeyEvent};

use crate::controller::SearchAction;
use crate::model::GlobalSearchScope;

use super::host::SearchHost;

fn stamp(ev: &KeyEvent) -> Option<usize> {
    (1..=5).find(|digit| char::from_digit(*digit as u32, 10).is_some_and(|c| ev.is_command(c)))
}

/// Keyboard semantics shared by desktop/mobile (install via
/// `.on_key_preview` so Escape wins over global shell shortcuts).
///
/// Escape closes, Return opens the highlighted row, Up/Down move selection
/// with wraparound, Tab/Shift+Tab cycle scopes, Cmd/Ctrl+1..5 pick a scope.
/// Returns `true` when the event was consumed.
pub fn handle_key_event<S: SearchHost + 'static>(state: &mut S, ev: &KeyEvent) -> bool {
    if !state.search().is_open() {
        return false;
    }
    if state.search().mode_menu_open() {
        return match ev.key {
            Key::Escape => {
                state
                    .search_mut()
                    .dispatch(SearchAction::SetModeMenuOpen(false));
                true
            }
            _ => false,
        };
    }
    match &ev.key {
        Key::Escape => {
            state.search_mut().dispatch(SearchAction::Close);
            true
        }
        Key::Enter => {
            state.search_mut().dispatch(SearchAction::Activate);
            true
        }
        Key::Down => {
            state.search_mut().dispatch(SearchAction::MoveActive(1));
            true
        }
        Key::Up => {
            state.search_mut().dispatch(SearchAction::MoveActive(-1));
            true
        }
        Key::Tab => {
            let current = state.search().scope();
            let index = GlobalSearchScope::ALL
                .iter()
                .position(|scope| *scope == current)
                .unwrap_or(0);
            let len = GlobalSearchScope::ALL.len();
            let next = if ev.mods.shift {
                (index + len - 1) % len
            } else {
                (index + 1) % len
            };
            state
                .search_mut()
                .dispatch(SearchAction::SetScope(GlobalSearchScope::ALL[next]));
            true
        }
        _ if stamp(ev).is_some() => {
            let index = stamp(ev).unwrap_or(1) - 1;
            state
                .search_mut()
                .dispatch(SearchAction::SetScope(GlobalSearchScope::ALL[index]));
            true
        }
        _ => false,
    }
}

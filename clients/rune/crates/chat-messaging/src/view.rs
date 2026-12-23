//! Rune views for the chat/messaging domain.
//!
//! Integration contract:
//! - implement [`MessagingHost`] on the app state (returning this crate's
//!   [`MessagingState`]),
//! - call [`view`] with the resolved [`ChatTokens`] and compact flag from
//!   `shell.rs`.
//!
//! All UI is composed from `chat_ui` tokens/primitives (no raw colors).

use std::rc::Rc;

use chat_core::proto;
use chat_platform::PickedFile;
use chat_ui::icons;
use chat_ui::kit::{
    self, Button as KitButton, ButtonSize, ButtonVariant, Style, Tone, Tooltip, TooltipSide,
};
use chat_ui::primitives::{ButtonKind, badge, button, caption, empty_state};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, GrowthSpec, ScrollSpec, Tx, col, el, row, text, text_input};

use crate::markdown;
use crate::service::MessagingService;
use crate::state::{Action, ConnectionPhase, Effect, HistoryState, MessagingState};

/// Host state integration seam. Implement on the root app state (e.g.
/// `chat_ui::shell::AppState` / `chat_rune` state) so view callbacks can
/// dispatch [`Action`]s into the embedded [`MessagingState`].
pub trait MessagingHost: 'static {
    fn messaging(&self) -> &MessagingState;
    fn messaging_mut(&mut self) -> &mut MessagingState;
}

impl MessagingHost for MessagingState {
    fn messaging(&self) -> &MessagingState {
        self
    }
    fn messaging_mut(&mut self) -> &mut MessagingState {
        self
    }
}

fn dispatch<S: MessagingHost>(action: Action) -> impl Fn(&mut S) + 'static {
    move |s: &mut S| s.messaging_mut().dispatch(action.clone())
}

/// Root messaging view: responsive sidebar + chat pane (two-pane desktop,
/// single-pane compact).
pub fn view<S: MessagingHost>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let m = state.messaging();
    let selected = m.selected_room_id.is_some();
    if compact {
        let body = if selected {
            chat_pane(state, t, true)
        } else {
            sidebar(state, t, true)
        };
        return col()
            .key("messaging-root")
            .w_full()
            .h_full()
            .fill(t.surface_0)
            .shape(t.paper_shape())
            .child(body);
    }
    row()
        .key("messaging-root")
        .w_full()
        .h_full()
        .fill(t.surface_0)
        .shape(t.paper_shape())
        .child(sidebar(state, t, false))
        .child(el().w(1.0).h_full().fill(t.border_subtle))
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .h_full()
                .child(chat_pane(state, t, false)),
        )
}

/// Pane-only variant used when the app shell already renders the workspace
/// rail + channel sidebar (root `AppState` integration). Renders the chat
/// pane (header, transcript, composer) without a duplicate room sidebar.
pub fn view_pane<S: MessagingHost>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let m = state.messaging();
    if m.selected_room_id.is_none() {
        return col()
            .key("chat-empty")
            .w_full()
            .h_full()
            .fill(t.surface_0)
            .child(empty_state(
                t,
                "Pick a room",
                "Choose a conversation from the sidebar to start reading.",
            ));
    }
    chat_pane(state, t, compact)
}

mod bubbles;
mod chat;
mod composer;
mod format;
mod sidebar;
#[cfg(test)]
mod tests;
mod transcript;

use bubbles::*;
use chat::*;
use composer::*;
use format::*;
use sidebar::sidebar;
use transcript::*;

/// Optional helper for integration agents: execute all currently queued
/// effects once via a [`MessagingService`].
pub async fn flush_effects<S: MessagingHost>(state: &mut S, service: &mut MessagingService) {
    service.pump(state.messaging_mut()).await;
}

/// Return the effects currently queued (useful for adapters/tests).
pub fn peek_effects<S: MessagingHost>(state: &S) -> Vec<Effect> {
    state.messaging().pending_effects_snapshot()
}

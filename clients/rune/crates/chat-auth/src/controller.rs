//! Auth/session/security state controller and Rune async bridge.
//!
//! UI events mutate form fields and call [`AuthController::dispatch`]. RPC
//! work executes off the UI thread through a `rune::Latest` latest-wins slot;
//! the returned [`Reply`] is applied on the UI thread by
//! [`AuthController::poll`]. Hosts wire the waker in `AppSpec::setup` and call
//! `poll` from `AppSpec::poll` (see crate docs), then read [`AuthState`] /
//! [`AuthUiState`] and render [`crate::view`].
//!
//! Session persistence reuses `chat_core::SessionManager` (opaque `ct1_`
//! tokens only; never logged, never in plain prefs).

mod action;
mod actions;
mod command;
mod core;
mod lifecycle;
mod replies;
mod security;
mod state;
mod transition;
#[cfg(test)]
mod tests;

pub use action::AuthAction;
pub use core::AuthController;
pub use state::{AuthState, AuthStatus, AuthUiState, now_ms};

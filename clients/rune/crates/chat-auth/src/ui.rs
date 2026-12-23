//! Token-only Rune auth/security UI.
//!
//! Hosts implement [`AuthHost`] around their `AppState` and embed [`view`]:
//!
//! ```ignore
//! impl chat_auth::AuthHost for AppState {
//!     fn auth(&self) -> &chat_auth::AuthController { &self.auth }
//!     fn auth_mut(&mut self) -> &mut chat_auth::AuthController { &mut self.auth }
//!     fn auth_tokens(&self, dark: bool) -> chat_ui::ChatTokens {
//!         chat_ui::ChatTokens::for_appearance(self.palette, dark)
//!     }
//! }
//! // root: `chat_auth::view::<AppState>(state, cx)`
//! ```
//!
//! All colors/radii/spacing come from [`ChatTokens`] + `chat_ui::theme::scale`
//! (no raw hex). Actions mutate the controller; async work is applied through
//! the host's `AppSpec::poll` hook.

mod common;
mod flows;
mod format;
mod security;
mod security_sections;
mod types;
mod view;

pub use types::{AuthHost, AuthScreen, RecoveryCodeSource, StepUpChoice};
pub use view::view;

use std::sync::Arc;
use std::time::Instant;

use chat_core::StoredSession;

use crate::error::{AuthError, AuthErrorReason};
use crate::model::*;
use crate::ui::AuthScreen;

use super::command::*;
use super::core::{AuthController, RESTORE_TIMEOUT};
use super::state::*;

impl AuthController {
    pub(super) fn poll_oidc_flow(&mut self) -> bool {
        let Some(flow) = self.oidc_flow.as_ref() else {
            return false;
        };
        if Instant::now() >= flow.deadline {
            self.oidc_flow = None;
            self.ui.oidc_pending_provider = None;
            self.ui.error = Some(
                AuthError::new(AuthErrorReason::OidcFailed)
                    .with_message("timed out waiting for browser callback"),
            );
            return true;
        }
        match flow.listener.poll_callback() {
            Ok(Some(cb)) => {
                let link = flow.link;
                self.oidc_flow = None;
                self.ui.oidc_pending_provider = None;
                self.handle_oidc_callback(cb, link);
                true
            }
            Ok(None) => false,
            Err(err) => {
                self.oidc_flow = None;
                self.ui.oidc_pending_provider = None;
                self.ui.error = Some(err);
                true
            }
        }
    }

    pub(super) fn maybe_auto_refresh(&mut self, now_ms: i64) -> bool {
        if self.state.status != AuthStatus::Authenticated
            || self.is_busy()
            || self.refresh_in_flight
        {
            return false;
        }
        let Some(expires_at) = self.state.snapshot.expires_at_ms else {
            return false;
        };
        if expires_at <= 0 {
            return false;
        }
        let margin = 60_000i64;
        if now_ms < expires_at.saturating_sub(margin) {
            return false;
        }
        self.start_refresh();
        true
    }

    pub(super) fn maybe_retry_logout(&mut self) -> bool {
        if self.is_busy() || self.logout_retries >= 3 {
            return false;
        }
        let Some(token) = self.pending_logout_token.clone() else {
            return false;
        };
        self.logout_retries += 1;
        let attempt = self.logout_retries;
        let backend = Arc::clone(&self.backend);
        let webauthn = self.webauthn.clone();
        self.state.pending = true;
        self.ui.pending = true;
        self.latest
            .request(Command::LogoutToken { token, attempt }, move |cmd| {
                execute(&backend, webauthn.as_ref(), cmd)
            });
        true
    }

    /// Restore a persisted, unexpired session at boot. Returns true when a
    /// signed-in session was restored (a Resume command is submitted).
    /// Synchronous reference API; UI callers should prefer
    /// [`Self::restore_session_async`] so a locked keyring never blocks them.
    pub fn restore_session(&mut self, now: i64) -> bool {
        match self.sessions.restore(now) {
            Ok(Some(stored)) => {
                self.apply_restored_session(stored);
                true
            }
            Ok(None) => {
                self.backend.set_token(None);
                self.state = AuthState::default();
                self.ui.screen = AuthScreen::Login;
                false
            }
            Err(err) => {
                tracing::warn!(%err, "session restore failed; signing out");
                self.backend.set_token(None);
                self.state = AuthState::default();
                self.ui.screen = AuthScreen::Login;
                false
            }
        }
    }

    /// Async boot restore: the secret-store read runs on the `Latest` worker
    /// (bounded by `RESTORE_TIMEOUT`), so UI polling never blocks. A landed
    /// session resumes through `poll`; absence falls through to provider
    /// loading; a locked/unavailable/timed-out store lands on sign-in with a
    /// visible error instead of hanging the app.
    pub fn restore_session_async(&mut self, now: i64) -> bool {
        if self.has_pending_reply() {
            return false;
        }
        self.backend.set_token(None);
        self.state = AuthState::default();
        self.state.status = AuthStatus::Restoring;
        self.state.pending = true;
        self.ui.screen = AuthScreen::Restoring;
        self.ui.pending = true;
        self.ui.error = None;
        let sessions = Arc::clone(&self.sessions);
        self.latest.request(now, move |now| {
            let (tx, rx) = std::sync::mpsc::channel();
            let reader = Arc::clone(&sessions);
            let spawned = std::thread::Builder::new()
                .name("chat-session-restore".into())
                .spawn(move || {
                    let _ = tx.send(reader.restore(now));
                });
            let result = match spawned {
                Ok(_) => match rx.recv_timeout(RESTORE_TIMEOUT) {
                    Ok(Ok(Some(stored))) => Ok(ReplyData::Restored(Some(stored))),
                    Ok(Ok(None)) => Ok(ReplyData::Restored(None)),
                    Ok(Err(err)) => Err(
                        AuthError::new(AuthErrorReason::Unavailable)
                            .with_message(format!("secret store unavailable: {err}")),
                    ),
                    Err(_) => Err(
                        AuthError::new(AuthErrorReason::Unavailable).with_message(
                            "secret store is locked or not responding; sign in to continue",
                        ),
                    ),
                },
                Err(err) => Err(
                    AuthError::new(AuthErrorReason::Unavailable)
                        .with_message(format!("could not start restore worker: {err}")),
                ),
            };
            Reply {
                kind: ReplyKind::RestoreSession,
                refresh_generation: None,
                result,
            }
        });
        true
    }

    pub(super) fn apply_restored_session(&mut self, stored: StoredSession) {
        self.backend.set_token(Some(stored.token.clone()));
        self.state.status = AuthStatus::Restoring;
        self.state.snapshot = AuthSnapshot {
            user: None,
            session_id: Some(stored.session_id.clone()),
            auth_method: AuthMethod::Unspecified,
            expires_at_ms: Some(stored.expires_at_ms),
            step_up_expires_at_ms: Some(stored.step_up_expires_at_ms).filter(|v| *v > 0),
            email_verified: stored.email_verified,
            mfa_verified: stored.mfa_verified,
        };
        self.state.pending = true;
        self.ui.screen = AuthScreen::Restoring;
        self.ui.pending = true;
        self.ui.error = None;
        self.submit(Command::Resume);
    }

    pub(super) fn submit(&self, command: Command) {
        let backend = Arc::clone(&self.backend);
        let webauthn = self.webauthn.clone();
        self.latest.request(command, move |cmd| {
            execute(&backend, webauthn.as_ref(), cmd)
        });
    }

    pub(super) fn begin_command(&mut self, kind: ReplyKind, command: Command) -> bool {
        let _ = kind;
        if self.is_busy() {
            return false;
        }
        self.state.pending = true;
        self.ui.pending = true;
        self.ui.error = None;
        self.ui.notice = None;
        self.submit(command);
        true
    }

}

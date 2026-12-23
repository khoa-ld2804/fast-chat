use crate::error::{AuthError, AuthErrorReason};
use crate::model::*;
use crate::ui::AuthScreen;

use super::command::*;
use super::core::AuthController;
use super::state::*;

impl AuthController {
    pub(super) fn accept_grant(&mut self, grant: SessionGrant) {
        let proto_grant: chat_core::proto::SessionGrant = (&grant).into();
        match self.sessions.accept_grant(&proto_grant) {
            Ok(stored) => {
                self.backend.set_token(Some(stored.token.clone()));
                self.state.status = AuthStatus::Authenticated;
                self.state.snapshot = AuthSnapshot::from_grant(&grant);
                self.state.pending = false;
                self.ui.pending = false;
                self.ui.error = None;
                self.ui.notice = None;
                self.ui.clear_secrets();
                self.ui.clear_ceremonies();
                self.ui.totp_enrollment = None;
                self.ui.recovery_codes.clear();
                self.ui.screen = AuthScreen::Security;
                // Load the security overview for settings/security panels.
                self.state.pending = true;
                self.ui.pending = true;
                self.submit(Command::LoadSecurity);
            }
            Err(err) => {
                tracing::warn!(%err, "failed to persist session grant");
                self.backend.set_token(None);
                self.state.status = AuthStatus::SignedOut;
                self.state.snapshot = AuthSnapshot::default();
                self.state.pending = false;
                self.ui.pending = false;
                self.ui.error = Some(
                    AuthError::new(AuthErrorReason::Internal)
                        .with_message(format!("could not persist session: {err}")),
                );
            }
        }
    }

    pub(super) fn handle_auth_outcome(&mut self, outcome: AuthOutcome) {
        match outcome {
            AuthOutcome::Session(grant) => self.accept_grant(grant),
            AuthOutcome::Mfa(mut challenge) => {
                if challenge.email.is_empty() {
                    if let AuthStatus::MfaPending(prev) = &self.state.status {
                        challenge.email = prev.email.clone();
                    }
                }
                self.ui.mfa_method = match challenge
                    .methods
                    .iter()
                    .copied()
                    .find(|m| matches!(m, MfaMethod::Totp | MfaMethod::RecoveryCode))
                {
                    Some(m) => m,
                    None => MfaMethod::Totp,
                };
                self.state.snapshot = AuthSnapshot::default();
                self.state.status = AuthStatus::MfaPending(challenge);
                self.state.pending = false;
                self.ui.pending = false;
                self.ui.error = None;
                self.ui.notice = None;
                self.ui.password.clear();
                self.ui.code.clear();
                self.ui.screen = AuthScreen::MfaChallenge;
            }
        }
    }

    pub(super) fn clear_local_session(&mut self) {
        let _ = self.sessions.clear();
        self.backend.set_token(None);
        self.refresh_in_flight = false;
        self.resume_after_refresh = false;
        self.ui.oidc_pending_provider = None;
        self.oidc_flow = None;
        self.state.status = AuthStatus::SignedOut;
        self.state.snapshot = AuthSnapshot::default();
        self.state.sessions.clear();
        self.state.mfa = None;
        self.state.passkeys.clear();
        self.state.identities.clear();
        self.state.pending = false;
        self.ui.pending = false;
        self.ui.clear_ceremonies();
        self.ui.totp_enrollment = None;
        self.ui.recovery_codes.clear();
        self.ui.clear_secrets();
    }

    pub(super) fn apply_error(&mut self, mut error: AuthError, kind: ReplyKind) {
        if let Some(provider) = self.ui.oidc_pending_provider.take() {
            if error.provider_id.is_none()
                && matches!(
                    error.reason,
                    AuthErrorReason::OidcFailed
                        | AuthErrorReason::OidcProviderUnavailable
                        | AuthErrorReason::InvalidGrant
                )
            {
                error.provider_id = Some(provider);
            }
        }
        if kind == ReplyKind::RefreshSession {
            self.refresh_in_flight = false;
        }
        if kind == ReplyKind::LogoutRetry {
            if self.logout_retries >= 3 {
                self.pending_logout_token = None;
                self.ui.notice = Some(
                    "Signed out on this device. Server sign-out will finish when it expires."
                        .into(),
                );
            }
            self.state.pending = false;
            self.ui.pending = false;
            return;
        }
        if kind == ReplyKind::RestoreSession {
            // Keyring locked/unavailable/timeout: never hang on Restoring.
            self.backend.set_token(None);
            self.state = AuthState::default();
            self.ui.screen = AuthScreen::Login;
            self.ui.pending = false;
            self.ui.error = Some(error);
            return;
        }
        // session_expired gets exactly one automatic refresh attempt before
        // local state is discarded (docs/10 §4).
        if error.reason == AuthErrorReason::SessionExpired
            && kind != ReplyKind::RefreshSession
            && !self.expired_refresh_attempted
            && self.sessions.token().is_some()
        {
            self.expired_refresh_attempted = true;
            self.state.pending = false;
            self.ui.pending = false;
            if kind == ReplyKind::Resume {
                self.resume_after_refresh = true;
            }
            if self.start_refresh() {
                return;
            }
        }
        match kind {
            ReplyKind::CompleteMfa => {
                if matches!(
                    error.reason,
                    AuthErrorReason::MfaChallengeExpired | AuthErrorReason::InvalidToken
                ) {
                    self.state.status = AuthStatus::SignedOut;
                    self.ui.screen = AuthScreen::Login;
                }
            }
            ReplyKind::Resume => {
                if error.reason.ends_session() {
                    self.clear_local_session();
                    self.ui.notice =
                        Some("Couldn’t restore your saved session. Sign in again.".into());
                } else {
                    // Transport/permission failures keep the saved session so
                    // an offline launch does not brick sign-in.
                    self.state.status = AuthStatus::SignedOut;
                    self.state.pending = false;
                    self.ui.screen = AuthScreen::Login;
                    self.ui.notice = Some(
                        "Couldn’t reach the server. Your saved session was kept; try again.".into(),
                    );
                }
            }
            ReplyKind::FinishPasskeyAssertion => {
                if !matches!(
                    error.reason,
                    AuthErrorReason::InvalidCode | AuthErrorReason::RateLimited
                ) {
                    self.ui.passkey_assertion = None;
                }
            }
            ReplyKind::FinishPasskeyRegistration => {
                if !matches!(
                    error.reason,
                    AuthErrorReason::InvalidCode | AuthErrorReason::RateLimited
                ) {
                    self.ui.passkey_registration = None;
                }
            }
            _ => {}
        }
        if error.reason.ends_session() && self.sessions.token().is_some() {
            self.clear_local_session();
            self.ui.screen = AuthScreen::Login;
        } else if error.reason.ends_session() && kind != ReplyKind::Resume {
            self.clear_local_session();
            self.ui.screen = AuthScreen::Login;
        }
        if error.reason == AuthErrorReason::OidcLinkRequired {
            self.ui.screen = AuthScreen::Login;
        }
        self.state.pending = false;
        self.ui.pending = false;
        self.ui.error = Some(error);
    }
}

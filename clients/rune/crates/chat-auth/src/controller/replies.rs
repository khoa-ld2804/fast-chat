use std::time::{Duration, Instant};

use crate::constants::*;
use crate::error::{AuthError, AuthErrorReason};
use crate::model::*;
use crate::oidc::*;
use crate::ui::{AuthScreen, RecoveryCodeSource};
use crate::validation::*;
use crate::webauthn::*;

use super::action::WithProvider;
use super::command::*;
use super::core::{AuthController, PendingOidcFlow};
use super::state::*;

impl AuthController {
    pub(super) fn apply_reply(&mut self, reply: Reply) {
        let Reply {
            kind,
            refresh_generation,
            result,
        } = reply;
        if kind == ReplyKind::RefreshSession {
            self.refresh_in_flight = false;
            if refresh_generation != Some(self.refresh_generation) {
                // Stale reply from a superseded refresh: never overwrite the
                // newer token/expiry or session state.
                return;
            }
        }
        self.state.pending = false;
        self.ui.pending = false;
        let result = match result {
            Ok(data) => data,
            Err(err) => {
                if kind == ReplyKind::Logout {
                    // Local sign-out still succeeds; keep the token only in
                    // memory for a bounded best-effort server revocation.
                    self.pending_logout_token = self.sessions.token();
                    self.logout_retries = 0;
                    self.clear_local_session();
                    self.ui.screen = AuthScreen::Login;
                    self.ui.notice = Some("Signed out on this device.".into());
                    self.ui.error = None;
                    return;
                }
                self.apply_error(err, kind);
                return;
            }
        };
        let _ = &refresh_generation;
        match kind {
            ReplyKind::RestoreSession => match result {
                ReplyData::Restored(Some(stored)) => self.apply_restored_session(stored),
                ReplyData::Restored(None) => {
                    self.backend.set_token(None);
                    self.state = AuthState::default();
                    self.ui.screen = AuthScreen::Login;
                    self.ui.pending = false;
                    self.begin_command(ReplyKind::LoadProviders, Command::LoadProviders);
                }
                _ => {}
            },
            ReplyKind::Register => {
                self.ui.error = None;
                self.ui.password.clear();
                self.ui.password_confirm.clear();
                self.ui.notice =
                    Some("Check your inbox to verify your email, then sign in.".into());
                self.ui.screen = AuthScreen::VerifyEmail;
            }
            ReplyKind::Login | ReplyKind::ExchangeAuthCode => {
                if let ReplyData::Auth(outcome) = result {
                    self.oidc_pending_cleanup(kind);
                    self.handle_auth_outcome(outcome);
                }
            }
            ReplyKind::VerifyEmail => {
                self.ui.error = None;
                self.ui.verify_token.clear();
                self.ui.notice = Some("Email verified. You can sign in now.".into());
                self.ui.screen = AuthScreen::Login;
            }
            ReplyKind::ResendVerification => {
                self.ui.error = None;
                self.ui.notice =
                    Some("If that address needs verification, a new link is on the way.".into());
            }
            ReplyKind::RequestPasswordReset => {
                self.ui.error = None;
                self.ui.notice =
                    Some("If that address has an account, a reset link is on the way.".into());
            }
            ReplyKind::ResetPassword => {
                self.ui.error = None;
                self.ui.clear_secrets();
                self.ui.notice = Some("Password reset. Sign in with your new password.".into());
                self.ui.screen = AuthScreen::Login;
            }
            ReplyKind::ChangePassword => {
                self.ui.error = None;
                self.ui.current_password.clear();
                self.ui.new_password.clear();
                self.ui.password_confirm.clear();
                self.ui.notice = Some("Password updated.".into());
                self.refresh_security();
            }
            ReplyKind::BeginPasskeyRegistration => {
                if let ReplyData::Ceremony(ceremony) = result {
                    if self.webauthn.is_none() {
                        self.apply_error(
                            AuthError::new(AuthErrorReason::PasskeyUnsupported),
                            ReplyKind::BeginPasskeyRegistration,
                        );
                        return;
                    }
                    if let Err(err) = validate_public_key_options(&ceremony.public_key_options_json)
                    {
                        self.apply_error(err, ReplyKind::BeginPasskeyRegistration);
                        return;
                    }
                    self.ui.error = None;
                    self.ui.passkey_registration = Some(ceremony.clone());
                    self.ui.credential_json.clear();
                    self.ui.notice = Some("Approve the passkey prompt on your device.".into());
                    let name = self.ui.passkey_name.text.trim().to_owned();
                    let name = if name.is_empty() {
                        "Passkey".to_owned()
                    } else {
                        match validate_passkey_name(&name) {
                            Ok(v) => v,
                            Err(reason) => {
                                self.apply_error(
                                    AuthError::new(reason).with_field("passkey_name"),
                                    ReplyKind::BeginPasskeyRegistration,
                                );
                                return;
                            }
                        }
                    };
                    if self.webauthn.is_some() {
                        self.state.pending = true;
                        self.ui.pending = true;
                        self.submit(Command::RunPasskeyRegistration {
                            ceremony_id: ceremony.ceremony_id,
                            options_json: ceremony.public_key_options_json,
                            name,
                        });
                    } else {
                        self.apply_error(
                            AuthError::new(AuthErrorReason::PasskeyUnsupported),
                            ReplyKind::BeginPasskeyRegistration,
                        );
                    }
                }
            }
            ReplyKind::FinishPasskeyRegistration => {
                self.ui.error = None;
                self.ui.passkey_registration = None;
                self.ui.credential_json.clear();
                self.ui.notice = Some("Passkey added.".into());
                self.refresh_security();
            }
            ReplyKind::BeginPasskeyAssertion => {
                if let ReplyData::AssertionCeremony(ceremony) = result {
                    if let Err(err) = validate_public_key_options(&ceremony.public_key_options_json)
                    {
                        self.apply_error(err, ReplyKind::BeginPasskeyAssertion);
                        return;
                    }
                    self.ui.error = None;
                    self.ui.passkey_assertion = Some(ceremony.clone());
                    self.ui.credential_json.clear();
                    self.ui.notice = Some("Approve the passkey prompt on your device.".into());
                    if self.webauthn.is_some() {
                        self.state.pending = true;
                        self.ui.pending = true;
                        self.submit(Command::RunPasskeyAssertion {
                            ceremony_id: ceremony.ceremony_id,
                            options_json: ceremony.public_key_options_json,
                        });
                    } else {
                        self.apply_error(
                            AuthError::new(AuthErrorReason::PasskeyUnsupported),
                            ReplyKind::BeginPasskeyAssertion,
                        );
                    }
                }
            }
            ReplyKind::FinishPasskeyAssertion => {
                if let ReplyData::Assertion(outcome) = result {
                    self.ui.error = None;
                    self.ui.passkey_assertion = None;
                    self.ui.credential_json.clear();
                    match outcome {
                        PasskeyAssertionOutcome::Auth(auth) => self.handle_auth_outcome(auth),
                        PasskeyAssertionOutcome::StepUp {
                            step_up_expires_at_ms,
                        } => {
                            self.apply_step_up(step_up_expires_at_ms);
                        }
                    }
                }
            }
            ReplyKind::DeletePasskey => {
                self.ui.error = None;
                self.ui.notice = Some("Passkey removed.".into());
                self.refresh_security();
            }
            ReplyKind::LoadProviders => {
                if let ReplyData::Providers(providers) = result {
                    let none = providers.is_empty();
                    self.state.providers = providers;
                    if none && self.ui.notice.is_none() && self.ui.error.is_none() {
                        self.ui.notice = Some(
                            "No single sign-on providers are configured on this server.".into(),
                        );
                    }
                }
            }
            ReplyKind::BeginOidcLink => {
                if let ReplyData::LinkStarted {
                    start_url,
                    loopback,
                } = result
                {
                    let provider = self.ui.oidc_pending_provider.clone().unwrap_or_default();
                    if let Err(err) = validate_start_url_str(&start_url) {
                        self.ui.oidc_pending_provider = None;
                        self.ui.error = Some(err.with_provider(provider));
                    } else {
                        match self.browser.open_url(&start_url) {
                            Ok(()) => {
                                self.ui.notice = Some(
                                    "Finish connecting single sign-on in your browser.".into(),
                                );
                                self.oidc_flow = Some(PendingOidcFlow {
                                    listener: loopback,
                                    link: true,
                                    deadline: Instant::now()
                                        + Duration::from_millis(OIDC_CALLBACK_TIMEOUT_MS),
                                });
                            }
                            Err(err) => {
                                self.ui.oidc_pending_provider = None;
                                self.ui.error = Some(
                                    AuthError::new(AuthErrorReason::OidcFailed)
                                        .with_message(err.to_string())
                                        .with_provider(provider),
                                );
                            }
                        }
                    }
                }
            }
            ReplyKind::UnlinkOidc => {
                self.ui.error = None;
                self.ui.notice = Some("Single sign-on disconnected.".into());
                self.refresh_security();
            }
            ReplyKind::CompleteMfa => {
                if let ReplyData::Auth(outcome) = result {
                    self.handle_auth_outcome(outcome);
                }
            }
            ReplyKind::BeginTotpEnrollment => {
                if let ReplyData::Totp(enrollment) = result {
                    self.ui.error = None;
                    self.ui.code.clear();
                    self.ui.totp_enrollment = Some(enrollment);
                    self.ui.notice =
                        Some("Enter the 6-digit code from your authenticator app.".into());
                }
            }
            ReplyKind::ConfirmTotpEnrollment => {
                if let ReplyData::Codes(codes) = result {
                    self.ui.error = None;
                    self.ui.code.clear();
                    self.ui.totp_enrollment = None;
                    self.ui.recovery_codes = codes;
                    self.ui.recovery_source = RecoveryCodeSource::Enroll;
                    self.ui.notice =
                        Some("Authenticator app on. Save your recovery codes now.".into());
                    self.refresh_security();
                }
            }
            ReplyKind::DisableTotp => {
                self.ui.error = None;
                self.ui.code.clear();
                self.ui.recovery_codes.clear();
                self.ui.notice = Some("Authenticator app turned off.".into());
                self.refresh_security();
            }
            ReplyKind::RegenerateRecoveryCodes => {
                if let ReplyData::Codes(codes) = result {
                    self.ui.error = None;
                    self.ui.code.clear();
                    self.ui.recovery_codes = codes;
                    self.ui.recovery_source = RecoveryCodeSource::Regenerate;
                    self.ui.notice =
                        Some("New recovery codes issued. Old codes no longer work.".into());
                    self.refresh_security();
                }
            }
            ReplyKind::StepUp => {
                if let ReplyData::StepUp(expires) = result {
                    self.apply_step_up(expires);
                }
            }
            ReplyKind::RefreshSession => {
                if let ReplyData::Refresh {
                    token,
                    expires_at_ms,
                } = result
                {
                    match self.sessions.apply_refresh(token.clone(), expires_at_ms) {
                        Ok(_) => {
                            self.backend.set_token(Some(token));
                            self.state.snapshot.expires_at_ms = Some(expires_at_ms);
                            self.expired_refresh_attempted = false;
                            self.ui.error = None;
                            if self.resume_after_refresh {
                                self.resume_after_refresh = false;
                                self.state.status = AuthStatus::Restoring;
                                self.ui.screen = AuthScreen::Restoring;
                                self.state.pending = true;
                                self.ui.pending = true;
                                self.submit(Command::Resume);
                            } else {
                                self.ui.notice = Some("Your session was refreshed.".into());
                            }
                        }
                        Err(err) => self.apply_error(
                            AuthError::new(AuthErrorReason::Internal).with_message(format!(
                                "could not persist refreshed session: {err}"
                            )),
                            ReplyKind::RefreshSession,
                        ),
                    }
                }
            }
            ReplyKind::Resume => {
                if let ReplyData::Resume(data) = result {
                    self.apply_resume(data);
                }
            }
            ReplyKind::LoadSecurity => {
                if let ReplyData::Security(security) = result {
                    self.apply_security(security);
                }
            }
            ReplyKind::RevokeSession => {
                self.ui.error = None;
                self.ui.notice = Some("Session signed out.".into());
                self.refresh_security();
            }
            ReplyKind::LogoutRetry => {
                self.pending_logout_token = None;
                self.logout_retries = 0;
            }
            ReplyKind::Logout => {
                self.clear_local_session();
                self.ui.screen = AuthScreen::Login;
                self.ui.notice = Some("Signed out.".into());
                self.ui.error = None;
            }
            ReplyKind::LogoutAll => {
                self.clear_local_session();
                self.ui.screen = AuthScreen::Login;
                self.ui.notice = Some("Signed out on all devices.".into());
                self.ui.error = None;
            }
        }
    }

    pub(super) fn oidc_pending_cleanup(&mut self, kind: ReplyKind) {
        if kind == ReplyKind::ExchangeAuthCode {
            self.ui.oidc_pending_provider = None;
        }
    }

    pub(super) fn apply_step_up(&mut self, step_up_expires_at_ms: i64) {
        self.ui.error = None;
        self.ui.step_up_code.clear();
        self.ui.notice = Some("Confirmed. Sensitive changes are unlocked for 5 minutes.".into());
        self.state.snapshot.step_up_expires_at_ms = Some(step_up_expires_at_ms).filter(|v| *v > 0);
        if let Some(mfa) = self.state.mfa.as_mut() {
            mfa.step_up_expires_at_ms = step_up_expires_at_ms;
        }
    }

    pub(super) fn apply_security(&mut self, security: SecurityData) {
        if let Some(current) = security.sessions.iter().find(|s| s.current) {
            self.state.snapshot.auth_method = current.auth_method;
            self.state.snapshot.session_id = Some(current.id.clone());
            if self.state.snapshot.expires_at_ms.is_none() {
                self.state.snapshot.expires_at_ms = Some(current.expires_at_ms);
            }
        }
        self.state.sessions = security.sessions;
        let step_up = security.mfa.step_up_expires_at_ms;
        self.state.mfa = Some(security.mfa);
        self.state.snapshot.step_up_expires_at_ms = Some(step_up).filter(|v| *v > 0);
        self.state.passkeys = security.passkeys;
        self.state.identities = security.identities;
        self.state.providers = security.providers;
    }

    pub(super) fn apply_resume(&mut self, data: ResumeData) {
        self.state.status = AuthStatus::Authenticated;
        self.state.snapshot.user = Some(data.user);
        if let Some(session_id) = data.session_id {
            self.state.snapshot.session_id = Some(session_id);
        }
        if let Some(current) = data.security.sessions.iter().find(|s| s.current) {
            self.state.snapshot.auth_method = current.auth_method;
            self.state.snapshot.mfa_verified = current.mfa_verified;
            self.state.snapshot.expires_at_ms = Some(current.expires_at_ms);
        }
        let step_up = data.security.mfa.step_up_expires_at_ms;
        self.state.mfa = Some(data.security.mfa);
        self.state.snapshot.step_up_expires_at_ms = Some(step_up).filter(|v| *v > 0);
        self.state.sessions = data.security.sessions;
        self.state.passkeys = data.security.passkeys;
        self.state.identities = data.security.identities;
        self.state.providers = data.security.providers;
        self.state.pending = false;
        self.ui.pending = false;
        self.ui.screen = AuthScreen::Security;
        self.ui.error = None;
    }
}

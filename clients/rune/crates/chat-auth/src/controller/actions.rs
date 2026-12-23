use std::time::Duration;

use crate::constants::*;
use crate::error::{AuthError, AuthErrorReason};
use crate::model::*;
use crate::ui::{AuthScreen, StepUpChoice};
use crate::validation::*;

use super::action::AuthAction;
use super::command::*;
use super::core::AuthController;
use super::state::*;

impl AuthController {
    pub(super) fn start_refresh(&mut self) -> bool {
        if self.refresh_in_flight || self.is_busy() {
            return false;
        }
        self.refresh_generation = self.refresh_generation.wrapping_add(1);
        let generation = self.refresh_generation;
        self.refresh_in_flight = true;
        self.state.pending = true;
        self.ui.pending = true;
        self.ui.error = None;
        self.ui.notice = None;
        self.submit(Command::RefreshSession { generation });
        true
    }

    pub(super) fn reject(&mut self, reason: AuthErrorReason, field: Option<AuthField>) -> bool {
        let mut err = AuthError::new(reason);
        if let Some(f) = field {
            err = err.with_field(f.as_str());
        }
        self.ui.error = Some(err);
        self.ui.pending = false;
        self.state.pending = false;
        false
    }

    pub(super) fn require_authenticated(&mut self) -> bool {
        if self.state.status == AuthStatus::Authenticated {
            true
        } else {
            self.reject(AuthErrorReason::Unauthenticated, None)
        }
    }

    /// Apply one UI action synchronously: validation + (when valid) queue RPC
    /// work. Returns false when local validation rejected it or nothing ran.
    pub fn dispatch(&mut self, action: AuthAction) -> bool {
        let allowed_while_busy = matches!(
            action,
            AuthAction::Open(_)
                | AuthAction::Input { .. }
                | AuthAction::SetMfaMethod(_)
                | AuthAction::SetStepUpChoice(_)
                | AuthAction::CancelCeremony
                | AuthAction::DismissRecoveryCodes
        );
        if !allowed_while_busy && self.is_busy() {
            return false;
        }
        match action {
            AuthAction::Open(screen) => self.open_screen(screen),
            AuthAction::Input { field, value } => {
                self.ui.set_field(field, value);
                true
            }
            AuthAction::Submit => self.submit_current_screen(),
            AuthAction::Start => {
                self.restore_session_async(now_ms());
                true
            }
            AuthAction::LoadProviders => {
                if self.ui.pending {
                    false
                } else {
                    self.begin_command(ReplyKind::LoadProviders, Command::LoadProviders)
                }
            }
            AuthAction::SubmitLogin => self.submit_login(),
            AuthAction::SubmitRegister => self.submit_register(),
            AuthAction::SubmitVerifyEmail => self.submit_verify_email(),
            AuthAction::ResendVerification => self.submit_resend(),
            AuthAction::SubmitForgotPassword => self.submit_forgot(),
            AuthAction::SubmitResetPassword => self.submit_reset(),
            AuthAction::SubmitChangePassword => self.submit_change_password(),
            AuthAction::SubmitMfa => self.submit_mfa(),
            AuthAction::SubmitStepUp => self.submit_step_up(),
            AuthAction::SetMfaMethod(method) => {
                self.ui.mfa_method = method;
                true
            }
            AuthAction::SetStepUpChoice(choice) => {
                self.ui.step_up_choice = choice;
                true
            }
            AuthAction::BeginPasskeyLogin => self.begin_passkey_assertion(PasskeyPurpose::Login),
            AuthAction::BeginPasskeyStepUp => self.begin_passkey_assertion(PasskeyPurpose::StepUp),
            AuthAction::FinishPasskeyAssertion { credential_json } => {
                self.finish_passkey_assertion(credential_json)
            }
            AuthAction::BeginPasskeyRegistration { name } => self.begin_passkey_registration(name),
            AuthAction::FinishPasskeyRegistration { credential_json } => {
                self.finish_passkey_registration(credential_json)
            }
            AuthAction::DeletePasskey(passkey_id) => self.delete_passkey(passkey_id),
            AuthAction::BeginOidcLogin(provider_id) => self.begin_oidc_login(provider_id),
            AuthAction::OidcCallback(target) => self.oidc_callback(target),
            AuthAction::BeginOidcLink(provider_id) => self.begin_oidc_link(provider_id),
            AuthAction::UnlinkOidc(provider_id) => self.unlink_oidc(provider_id),
            AuthAction::RefreshSession => {
                if !self.require_authenticated() {
                    return false;
                }
                self.start_refresh()
            }
            AuthAction::RefreshSecurity => self.refresh_security(),
            AuthAction::RevokeSession(session_id) => self.revoke_session(session_id),
            AuthAction::Logout => {
                self.ui.notice = None;
                self.ui.error = None;
                self.ui.pending = true;
                self.state.pending = true;
                self.submit(Command::Logout);
                true
            }
            AuthAction::LogoutAll => {
                if !self.require_authenticated() {
                    return false;
                }
                self.begin_command(ReplyKind::LogoutAll, Command::LogoutAll)
            }
            AuthAction::BeginTotpEnrollment => {
                if !self.require_authenticated() {
                    return false;
                }
                self.ui.error = None;
                self.ui.notice = None;
                self.state.pending = true;
                self.ui.pending = true;
                self.submit(Command::BeginTotpEnrollment);
                true
            }
            AuthAction::ConfirmTotpEnrollment { ceremony_id, code } => {
                self.confirm_totp(ceremony_id, code)
            }
            AuthAction::DisableTotp { method, code } => self.disable_totp(method, code),
            AuthAction::RegenerateRecoveryCodes { method, code } => {
                self.regenerate_recovery(method, code)
            }
            AuthAction::StepUp(proof) => self.step_up(proof),
            AuthAction::CancelCeremony => {
                self.ui.totp_enrollment = None;
                self.ui.passkey_registration = None;
                self.ui.passkey_assertion = None;
                self.ui.credential_json.clear();
                self.ui.oidc_pending_provider = None;
                self.oidc_flow = None;
                self.ui.error = None;
                true
            }
            AuthAction::DismissRecoveryCodes => {
                self.ui.recovery_codes.clear();
                true
            }
        }
    }

    /// Test/synchronous convenience: dispatch, then poll until the worker
    /// reply lands or `timeout` elapses.
    pub fn dispatch_blocking(&mut self, action: AuthAction, timeout: Duration) -> bool {
        let accepted = self.dispatch(action);
        let deadline = std::time::Instant::now() + timeout;
        loop {
            self.poll();
            if !self.has_pending_reply() && !self.ui.pending && !self.state.pending {
                break;
            }
            // A submitted command becomes pending on the Latest slot right
            // away; keep polling until it lands and no follow-up is queued.
            if std::time::Instant::now() >= deadline {
                break;
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        self.poll();
        accepted
    }

    pub(super) fn open_screen(&mut self, screen: AuthScreen) -> bool {
        if screen == AuthScreen::Security && !self.state.is_authenticated() {
            return false;
        }
        if matches!(
            screen,
            AuthScreen::Login | AuthScreen::Register | AuthScreen::ForgotPassword
        ) && matches!(self.state.status, AuthStatus::MfaPending(_))
        {
            self.state.status = AuthStatus::SignedOut;
            self.ui.code.clear();
            self.ui.password.clear();
        }
        self.ui.screen = screen;
        self.ui.error = None;
        self.ui.notice = None;
        true
    }

    pub(super) fn submit_current_screen(&mut self) -> bool {
        match self.ui.screen {
            AuthScreen::Login => self.submit_login(),
            AuthScreen::Register => self.submit_register(),
            AuthScreen::VerifyEmail => self.submit_verify_email(),
            AuthScreen::ForgotPassword => self.submit_forgot(),
            AuthScreen::ResetPassword => self.submit_reset(),
            AuthScreen::MfaChallenge => self.submit_mfa(),
            AuthScreen::Security | AuthScreen::Restoring => false,
        }
    }

    pub(super) fn submit_login(&mut self) -> bool {
        if self.ui.pending {
            return false;
        }
        let email = match validate_email(&self.ui.email.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::Email)),
        };
        let password = self.ui.password.text.clone();
        if password.is_empty() || password.len() > PASSWORD_MAX_BYTES {
            return self.reject(AuthErrorReason::InvalidPassword, Some(AuthField::Password));
        }
        self.begin_command(
            ReplyKind::Login,
            Command::Login {
                email,
                password,
                device_id: self.device_id.clone(),
                device_name: self.device_name.clone(),
            },
        )
    }

    pub(super) fn submit_register(&mut self) -> bool {
        if self.ui.pending {
            return false;
        }
        let email = match validate_email(&self.ui.email.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::Email)),
        };
        let password = match validate_password(&self.ui.password.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::Password)),
        };
        if !self.ui.password_confirm.text.is_empty() && self.ui.password_confirm.text != password {
            return self.reject(
                AuthErrorReason::InvalidPassword,
                Some(AuthField::PasswordConfirm),
            );
        }
        let handle_input = self.ui.handle.text.trim();
        let handle_raw = if handle_input.is_empty() {
            suggest_handle(&email)
        } else {
            handle_input.to_owned()
        };
        let handle = match validate_handle(&handle_raw) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::Handle)),
        };
        let display_input = self.ui.display_name.text.trim();
        let display_name = if display_input.is_empty() {
            handle.clone()
        } else {
            match validate_display_name(display_input) {
                Ok(v) => v,
                Err(reason) => return self.reject(reason, Some(AuthField::DisplayName)),
            }
        };
        self.begin_command(
            ReplyKind::Register,
            Command::Register {
                email,
                password,
                handle,
                display_name,
            },
        )
    }

    pub(super) fn submit_verify_email(&mut self) -> bool {
        if self.ui.pending {
            return false;
        }
        let token = match validate_reset_token(&self.ui.verify_token.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::VerifyToken)),
        };
        self.begin_command(ReplyKind::VerifyEmail, Command::VerifyEmail { token })
    }

    pub(super) fn submit_resend(&mut self) -> bool {
        if self.ui.pending {
            return false;
        }
        let email = match validate_email(&self.ui.email.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::Email)),
        };
        self.begin_command(
            ReplyKind::ResendVerification,
            Command::ResendVerification { email },
        )
    }

    pub(super) fn submit_forgot(&mut self) -> bool {
        if self.ui.pending {
            return false;
        }
        let email = match validate_email(&self.ui.email.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::Email)),
        };
        self.begin_command(
            ReplyKind::RequestPasswordReset,
            Command::RequestPasswordReset { email },
        )
    }

    pub(super) fn submit_reset(&mut self) -> bool {
        if self.ui.pending {
            return false;
        }
        let token = match validate_reset_token(&self.ui.reset_token.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::ResetToken)),
        };
        let new_password = match validate_password(&self.ui.new_password.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::NewPassword)),
        };
        if !self.ui.password_confirm.text.is_empty()
            && self.ui.password_confirm.text != new_password
        {
            return self.reject(
                AuthErrorReason::InvalidPassword,
                Some(AuthField::PasswordConfirm),
            );
        }
        self.begin_command(
            ReplyKind::ResetPassword,
            Command::ResetPassword {
                token,
                new_password,
            },
        )
    }

    pub(super) fn submit_change_password(&mut self) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        let current_password = self.ui.current_password.text.clone();
        if current_password.is_empty() {
            return self.reject(
                AuthErrorReason::InvalidPassword,
                Some(AuthField::CurrentPassword),
            );
        }
        let new_password = match validate_password(&self.ui.new_password.text) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::NewPassword)),
        };
        if !self.ui.password_confirm.text.is_empty()
            && self.ui.password_confirm.text != new_password
        {
            return self.reject(
                AuthErrorReason::InvalidPassword,
                Some(AuthField::PasswordConfirm),
            );
        }
        self.begin_command(
            ReplyKind::ChangePassword,
            Command::ChangePassword {
                current_password,
                new_password,
            },
        )
    }

    pub(super) fn submit_mfa(&mut self) -> bool {
        if self.ui.pending {
            return false;
        }
        let AuthStatus::MfaPending(challenge) = self.state.status.clone() else {
            return self.reject(AuthErrorReason::InvalidRequest, None);
        };
        let method = if challenge.methods.contains(&self.ui.mfa_method)
            && self.ui.mfa_method != MfaMethod::Unspecified
        {
            self.ui.mfa_method
        } else if let Some(first) = challenge.methods.first().copied() {
            first
        } else {
            MfaMethod::Totp
        };
        self.ui.mfa_method = method;
        let code = match method {
            MfaMethod::Totp => {
                if !is_totp_code_format(&self.ui.code.text) {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::Code));
                }
                digits_only(&self.ui.code.text, TOTP_DIGITS)
            }
            MfaMethod::RecoveryCode => {
                let v = self.ui.code.text.trim().to_owned();
                if v.is_empty() {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::Code));
                }
                v
            }
            MfaMethod::Unspecified => {
                return self.reject(AuthErrorReason::InvalidRequest, None);
            }
        };
        self.state.pending = true;
        self.ui.pending = true;
        self.ui.error = None;
        self.ui.notice = None;
        self.submit(Command::CompleteMfa {
            challenge_token: challenge.challenge_token,
            method,
            code,
        });
        true
    }

    pub(super) fn submit_step_up(&mut self) -> bool {
        match self.ui.step_up_choice {
            StepUpChoice::Passkey => self.begin_passkey_assertion(PasskeyPurpose::StepUp),
            StepUpChoice::Password => {
                let password = self.ui.step_up_code.text.clone();
                if password.is_empty() {
                    return self.reject(
                        AuthErrorReason::InvalidPassword,
                        Some(AuthField::StepUpCode),
                    );
                }
                self.step_up(StepUpProof::Password { password })
            }
            StepUpChoice::Totp => {
                if !is_totp_code_format(&self.ui.step_up_code.text) {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::StepUpCode));
                }
                let code = digits_only(&self.ui.step_up_code.text, TOTP_DIGITS);
                self.step_up(StepUpProof::Totp { code })
            }
            StepUpChoice::RecoveryCode => {
                let code = self.ui.step_up_code.text.trim().to_owned();
                if code.is_empty() {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::StepUpCode));
                }
                self.step_up(StepUpProof::RecoveryCode { code })
            }
        }
    }
}

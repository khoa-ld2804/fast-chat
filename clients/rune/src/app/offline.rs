//! Placeholder auth backend for demo/builds without a configured channel.

use super::*;

// Placeholder auth backend for demo/builds without a configured channel.
#[derive(Debug, Default)]
pub(super) struct OfflineBackend;

fn offline<T>() -> Result<T, chat_auth::AuthError> {
    Err(
        chat_auth::AuthError::new(chat_auth::AuthErrorReason::Unavailable)
            .with_message("offline demo backend"),
    )
}

impl chat_auth::AuthBackend for OfflineBackend {
    fn set_token(&self, _token: Option<String>) {}
    fn register_email(
        &self,
        _: &str,
        _: &str,
        _: &str,
        _: &str,
    ) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn login_email(
        &self,
        _: &str,
        _: &str,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::AuthOutcome, chat_auth::AuthError> {
        offline()
    }
    fn verify_email(&self, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn resend_verification_email(&self, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn request_password_reset(&self, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn reset_password(&self, _: &str, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn change_password(&self, _: &str, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn begin_passkey_registration(
        &self,
        _: &str,
    ) -> Result<chat_auth::PasskeyCeremony, chat_auth::AuthError> {
        offline()
    }
    fn finish_passkey_registration(
        &self,
        _: &str,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::PasskeyInfo, chat_auth::AuthError> {
        offline()
    }
    fn begin_passkey_assertion(
        &self,
        _: chat_auth::PasskeyPurpose,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::PasskeyAssertionCeremony, chat_auth::AuthError> {
        offline()
    }
    fn finish_passkey_assertion(
        &self,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::PasskeyAssertionOutcome, chat_auth::AuthError> {
        offline()
    }
    fn list_passkeys(&self) -> Result<Vec<chat_auth::PasskeyInfo>, chat_auth::AuthError> {
        offline()
    }
    fn delete_passkey(&self, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn list_oidc_providers(&self) -> Result<Vec<chat_auth::OidcProvider>, chat_auth::AuthError> {
        offline()
    }
    fn exchange_auth_code(
        &self,
        _: &str,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::AuthOutcome, chat_auth::AuthError> {
        offline()
    }
    fn begin_oidc_link(&self, _: &str) -> Result<String, chat_auth::AuthError> {
        offline()
    }
    fn unlink_oidc_identity(&self, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn list_identities(&self) -> Result<Vec<chat_auth::IdentityInfo>, chat_auth::AuthError> {
        offline()
    }
    fn complete_mfa(
        &self,
        _: &str,
        _: chat_auth::MfaMethod,
        _: &str,
    ) -> Result<chat_auth::AuthOutcome, chat_auth::AuthError> {
        offline()
    }
    fn get_mfa_status(&self) -> Result<chat_auth::MfaStatus, chat_auth::AuthError> {
        offline()
    }
    fn begin_totp_enrollment(&self) -> Result<chat_auth::TotpEnrollment, chat_auth::AuthError> {
        offline()
    }
    fn confirm_totp_enrollment(
        &self,
        _: &str,
        _: &str,
    ) -> Result<Vec<String>, chat_auth::AuthError> {
        offline()
    }
    fn disable_totp(&self, _: chat_auth::MfaMethod, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn regenerate_recovery_codes(
        &self,
        _: chat_auth::MfaMethod,
        _: &str,
    ) -> Result<Vec<String>, chat_auth::AuthError> {
        offline()
    }
    fn step_up(&self, _: &chat_auth::StepUpProof) -> Result<i64, chat_auth::AuthError> {
        offline()
    }
    fn get_me(&self) -> Result<chat_auth::AuthUser, chat_auth::AuthError> {
        offline()
    }
    fn refresh_session(&self) -> Result<(String, i64), chat_auth::AuthError> {
        offline()
    }
    fn logout(&self) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn logout_all(&self) -> Result<(), chat_auth::AuthError> {
        offline()
    }
    fn list_sessions(&self) -> Result<Vec<chat_auth::SessionInfo>, chat_auth::AuthError> {
        offline()
    }
    fn revoke_session(&self, _: &str) -> Result<(), chat_auth::AuthError> {
        offline()
    }
}

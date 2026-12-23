use crate::error::AuthError;
use crate::model::*;

/// Complete concrete auth/security RPC surface used by the controller.
pub trait AuthBackend: Send + Sync {
    fn set_token(&self, token: Option<String>);

    fn register_email(
        &self,
        email: &str,
        password: &str,
        handle: &str,
        display_name: &str,
    ) -> Result<(), AuthError>;
    fn login_email(
        &self,
        email: &str,
        password: &str,
        device_id: &str,
        device_name: &str,
    ) -> Result<AuthOutcome, AuthError>;
    fn verify_email(&self, token: &str) -> Result<(), AuthError>;
    fn resend_verification_email(&self, email: &str) -> Result<(), AuthError>;
    fn request_password_reset(&self, email: &str) -> Result<(), AuthError>;
    fn reset_password(&self, token: &str, new_password: &str) -> Result<(), AuthError>;
    fn change_password(&self, current_password: &str, new_password: &str) -> Result<(), AuthError>;

    fn begin_passkey_registration(&self, name: &str) -> Result<PasskeyCeremony, AuthError>;
    fn finish_passkey_registration(
        &self,
        ceremony_id: &str,
        credential_json: &str,
        name: &str,
    ) -> Result<PasskeyInfo, AuthError>;
    fn begin_passkey_assertion(
        &self,
        purpose: PasskeyPurpose,
        device_id: &str,
        device_name: &str,
    ) -> Result<PasskeyAssertionCeremony, AuthError>;
    fn finish_passkey_assertion(
        &self,
        ceremony_id: &str,
        credential_json: &str,
    ) -> Result<PasskeyAssertionOutcome, AuthError>;
    fn list_passkeys(&self) -> Result<Vec<PasskeyInfo>, AuthError>;
    fn delete_passkey(&self, passkey_id: &str) -> Result<(), AuthError>;

    fn list_oidc_providers(&self) -> Result<Vec<OidcProvider>, AuthError>;
    fn exchange_auth_code(
        &self,
        code: &str,
        device_id: &str,
        device_name: &str,
    ) -> Result<AuthOutcome, AuthError>;
    fn begin_oidc_link(&self, provider_id: &str) -> Result<String, AuthError>;
    fn unlink_oidc_identity(&self, provider_id: &str) -> Result<(), AuthError>;
    fn list_identities(&self) -> Result<Vec<IdentityInfo>, AuthError>;

    fn complete_mfa(
        &self,
        challenge_token: &str,
        method: MfaMethod,
        code: &str,
    ) -> Result<AuthOutcome, AuthError>;
    fn get_mfa_status(&self) -> Result<MfaStatus, AuthError>;
    fn begin_totp_enrollment(&self) -> Result<TotpEnrollment, AuthError>;
    fn confirm_totp_enrollment(
        &self,
        ceremony_id: &str,
        code: &str,
    ) -> Result<Vec<String>, AuthError>;
    fn disable_totp(&self, method: MfaMethod, code: &str) -> Result<(), AuthError>;
    fn regenerate_recovery_codes(
        &self,
        method: MfaMethod,
        code: &str,
    ) -> Result<Vec<String>, AuthError>;
    fn step_up(&self, proof: &StepUpProof) -> Result<i64, AuthError>;

    fn get_me(&self) -> Result<AuthUser, AuthError>;
    fn refresh_session(&self) -> Result<(String, i64), AuthError>;
    fn logout(&self) -> Result<(), AuthError>;
    fn logout_all(&self) -> Result<(), AuthError>;
    fn list_sessions(&self) -> Result<Vec<SessionInfo>, AuthError>;
    fn revoke_session(&self, session_id: &str) -> Result<(), AuthError>;

    /// Best-effort revoke using an explicit token (used when the local session
    /// was already cleared after a failed Logout RPC). Default ignores the
    /// token and calls `logout` with the currently configured token.
    fn logout_token(&self, token: &str) -> Result<(), AuthError> {
        self.set_token(Some(token.to_owned()));
        let result = self.logout();
        self.set_token(None);
        result
    }
}

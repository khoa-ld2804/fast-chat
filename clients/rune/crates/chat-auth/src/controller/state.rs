use std::time::{SystemTime, UNIX_EPOCH};

use crate::error::AuthError;
use crate::model::*;
use crate::ui::{AuthScreen, RecoveryCodeSource, StepUpChoice};
use crate::validation::*;

/// Current epoch milliseconds.
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// High-level auth lifecycle status.
#[derive(Debug, Clone, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthStatus {
    #[default]
    SignedOut,
    /// A stored token was restored and `GetMe` is in flight.
    Restoring,
    /// Login returned an MFA challenge (no session token yet).
    MfaPending(MfaChallenge),
    Authenticated,
}

/// Serializable auth/session/security state (no tokens, no form secrets).
#[derive(Debug, Clone, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
pub struct AuthState {
    pub status: AuthStatus,
    pub snapshot: AuthSnapshot,
    pub sessions: Vec<SessionInfo>,
    pub mfa: Option<MfaStatus>,
    pub passkeys: Vec<PasskeyInfo>,
    pub identities: Vec<IdentityInfo>,
    pub providers: Vec<OidcProvider>,
    /// True while an async command is in flight.
    pub pending: bool,
}

impl AuthState {
    pub fn is_authenticated(&self) -> bool {
        self.status == AuthStatus::Authenticated
    }

    pub fn is_signed_out(&self) -> bool {
        self.status == AuthStatus::SignedOut
    }

    pub fn needs_mfa(&self) -> bool {
        matches!(self.status, AuthStatus::MfaPending(_))
    }

    pub fn is_restoring(&self) -> bool {
        self.status == AuthStatus::Restoring
    }

    pub fn user(&self) -> Option<&AuthUser> {
        self.snapshot.user.as_ref()
    }

    /// Fresh-auth step-up remaining time (ms) at `now`.
    pub fn step_up_remaining_ms(&self, now: i64) -> Option<i64> {
        step_up_remaining_ms(self.snapshot.step_up_expires_at_ms, now)
    }

    pub fn mfa_status(&self) -> MfaStatus {
        self.mfa.clone().unwrap_or_default()
    }

    pub fn security_overview(&self) -> Option<SecurityOverview> {
        let user = self.user()?.clone();
        Some(SecurityOverview {
            user,
            mfa: self.mfa_status(),
            passkeys: self.passkeys.clone(),
            sessions: self.sessions.clone(),
            identities: self.identities.clone(),
            providers: self.providers.clone(),
            step_up_expires_at_ms: self.snapshot.step_up_expires_at_ms.filter(|v| *v > 0),
        })
    }

    pub fn step_up_active(&self, now: i64) -> bool {
        self.step_up_remaining_ms(now).is_some()
    }
}

/// Form fields and transient UI state (Rune `TextEdit`s live here, keeping
/// [`AuthState`] serializable).
#[derive(Clone)]
pub struct AuthUiState {
    pub screen: AuthScreen,
    pub email: rune::TextEdit,
    pub password: rune::TextEdit,
    pub password_confirm: rune::TextEdit,
    pub handle: rune::TextEdit,
    pub display_name: rune::TextEdit,
    pub handle_touched: bool,
    pub verify_token: rune::TextEdit,
    pub reset_token: rune::TextEdit,
    pub new_password: rune::TextEdit,
    pub current_password: rune::TextEdit,
    pub code: rune::TextEdit,
    pub recovery_code: rune::TextEdit,
    pub passkey_name: rune::TextEdit,
    pub credential_json: rune::TextEdit,
    pub step_up_code: rune::TextEdit,
    /// Error shown in the calm alert. UI never prints raw codes.
    pub error: Option<AuthError>,
    /// Neutral success/next-step notice.
    pub notice: Option<String>,
    /// Method selector for MFA challenge/enrollment/disable/regenerate.
    pub mfa_method: MfaMethod,
    /// Method selector for security step-up.
    pub step_up_choice: StepUpChoice,
    pub recovery_source: RecoveryCodeSource,
    pub totp_enrollment: Option<TotpEnrollment>,
    pub passkey_registration: Option<PasskeyCeremony>,
    pub passkey_assertion: Option<PasskeyAssertionCeremony>,
    pub passkey_purpose: PasskeyPurpose,
    pub recovery_codes: Vec<String>,
    pub pending: bool,
    /// Provider whose browser handoff is in flight (for error enrichment).
    pub oidc_pending_provider: Option<String>,
}

impl Default for AuthUiState {
    fn default() -> Self {
        Self {
            screen: AuthScreen::Login,
            email: rune::TextEdit::new(""),
            password: rune::TextEdit::default().secure(),
            password_confirm: rune::TextEdit::default().secure(),
            handle: rune::TextEdit::new(""),
            display_name: rune::TextEdit::new(""),
            handle_touched: false,
            verify_token: rune::TextEdit::new(""),
            reset_token: rune::TextEdit::new(""),
            new_password: rune::TextEdit::default().secure(),
            current_password: rune::TextEdit::default().secure(),
            code: rune::TextEdit::new(""),
            recovery_code: rune::TextEdit::new(""),
            passkey_name: rune::TextEdit::new(""),
            credential_json: rune::TextEdit::new(""),
            step_up_code: rune::TextEdit::default().secure(),
            error: None,
            notice: None,
            mfa_method: MfaMethod::Totp,
            step_up_choice: StepUpChoice::Password,
            recovery_source: RecoveryCodeSource::Enroll,
            totp_enrollment: None,
            passkey_registration: None,
            passkey_assertion: None,
            passkey_purpose: PasskeyPurpose::Login,
            recovery_codes: Vec::new(),
            pending: false,
            oidc_pending_provider: None,
        }
    }
}

impl AuthUiState {
    /// Borrow the `TextEdit` for a named field.
    pub fn edit(&self, field: AuthField) -> &rune::TextEdit {
        match field {
            AuthField::Email => &self.email,
            AuthField::Password => &self.password,
            AuthField::PasswordConfirm => &self.password_confirm,
            AuthField::Handle => &self.handle,
            AuthField::DisplayName => &self.display_name,
            AuthField::VerifyToken => &self.verify_token,
            AuthField::ResetToken => &self.reset_token,
            AuthField::NewPassword => &self.new_password,
            AuthField::CurrentPassword => &self.current_password,
            AuthField::Code => &self.code,
            AuthField::RecoveryCode => &self.recovery_code,
            AuthField::PasskeyName => &self.passkey_name,
            AuthField::StepUpCode => &self.step_up_code,
            AuthField::CredentialJson => &self.credential_json,
        }
    }

    /// Mutably borrow the `TextEdit` for a named field (for `.on_edit`).
    pub fn edit_mut(&mut self, field: AuthField) -> &mut rune::TextEdit {
        match field {
            AuthField::Email => &mut self.email,
            AuthField::Password => &mut self.password,
            AuthField::PasswordConfirm => &mut self.password_confirm,
            AuthField::Handle => &mut self.handle,
            AuthField::DisplayName => &mut self.display_name,
            AuthField::VerifyToken => &mut self.verify_token,
            AuthField::ResetToken => &mut self.reset_token,
            AuthField::NewPassword => &mut self.new_password,
            AuthField::CurrentPassword => &mut self.current_password,
            AuthField::Code => &mut self.code,
            AuthField::RecoveryCode => &mut self.recovery_code,
            AuthField::PasskeyName => &mut self.passkey_name,
            AuthField::StepUpCode => &mut self.step_up_code,
            AuthField::CredentialJson => &mut self.credential_json,
        }
    }

    /// Set a field's text and keep auto-suggested handle behavior in sync.
    pub fn set_field(&mut self, field: AuthField, value: impl Into<String>) {
        let value = value.into();
        if field == AuthField::Handle {
            self.handle_touched = true;
        }
        self.edit_mut(field).replace_text(value);
        if !self.handle_touched {
            match field {
                AuthField::Email => {
                    let local = self.email.text.split('@').next().unwrap_or("");
                    self.handle.replace_text(suggest_handle(local));
                }
                AuthField::DisplayName => {
                    self.handle
                        .replace_text(suggest_handle(&self.display_name.text));
                }
                _ => {}
            }
        }
        self.error = None;
    }

    /// Label for the current step-up choice.
    pub fn step_up_label(&self) -> &'static str {
        self.step_up_choice.label()
    }

    /// Copy for a calm error banner (`title`, `detail`) without raw codes.
    pub fn error_copy(&self) -> Option<(String, String)> {
        self.error.as_ref().map(AuthError::copy)
    }

    /// Clear secrets from all secure fields (password/TOTP/recovery/credential).
    pub fn clear_secrets(&mut self) {
        self.password.clear();
        self.password_confirm.clear();
        self.current_password.clear();
        self.new_password.clear();
        self.code.clear();
        self.recovery_code.clear();
        self.step_up_code.clear();
        self.credential_json.clear();
        self.verify_token.clear();
        self.reset_token.clear();
    }

    /// Clear inline ceremony state (after completion or cancellation).
    pub fn clear_ceremonies(&mut self) {
        self.passkey_registration = None;
        self.passkey_assertion = None;
        self.oidc_pending_provider = None;
    }
}


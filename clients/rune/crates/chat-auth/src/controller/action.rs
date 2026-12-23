use chat_core::StoredSession;

use crate::error::AuthError;
use crate::model::{MfaMethod, StepUpProof};
use crate::ui::{AuthScreen, StepUpChoice};
use crate::validation::AuthField;

/// All UI actions accepted by [`AuthController::dispatch`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuthAction {
    /// Boot hook: restore session (Resume) or load OIDC providers.
    Start,
    Open(AuthScreen),
    Input {
        field: AuthField,
        value: String,
    },
    Submit,
    SubmitLogin,
    SubmitRegister,
    SubmitVerifyEmail,
    ResendVerification,
    SubmitForgotPassword,
    SubmitResetPassword,
    SubmitChangePassword,
    SubmitMfa,
    SubmitStepUp,
    SetMfaMethod(MfaMethod),
    SetStepUpChoice(StepUpChoice),
    BeginPasskeyLogin,
    BeginPasskeyStepUp,
    FinishPasskeyAssertion {
        credential_json: String,
    },
    BeginPasskeyRegistration {
        name: String,
    },
    FinishPasskeyRegistration {
        credential_json: String,
    },
    DeletePasskey(String),
    BeginOidcLogin(String),
    /// Browser/deep-link callback target containing `code`/`linked`/`error`.
    OidcCallback(String),
    BeginOidcLink(String),
    UnlinkOidc(String),
    RefreshSession,
    RefreshSecurity,
    RevokeSession(String),
    Logout,
    LogoutAll,
    BeginTotpEnrollment,
    ConfirmTotpEnrollment {
        ceremony_id: String,
        code: String,
    },
    DisableTotp {
        method: MfaMethod,
        code: String,
    },
    RegenerateRecoveryCodes {
        method: MfaMethod,
        code: String,
    },
    StepUp(StepUpProof),
    LoadProviders,
    /// Dismiss the active TOTP/passkey/OIDC ceremony or recovery code panel.
    CancelCeremony,
    /// Hide generated recovery codes after the user confirms storage.
    DismissRecoveryCodes,
}

impl AuthAction {
    /// Construct `Input` action helper.
    pub fn input(field: AuthField, value: impl Into<String>) -> Self {
        Self::Input {
            field,
            value: value.into(),
        }
    }
}

/// Helper trait to enrich AuthError with provider id.
pub(super) trait WithProvider {
    fn with_provider(self, provider: impl Into<String>) -> Self;
}

impl WithProvider for AuthError {
    fn with_provider(mut self, provider: impl Into<String>) -> Self {
        let provider = provider.into();
        if !provider.is_empty() {
            self.provider_id = Some(provider);
        }
        self
    }
}

// Keep the stored-session type referenced in docs/tests for callers that
// inspect persistence directly.
#[allow(dead_code)]
fn _stored_session_marker(_: &StoredSession) {}

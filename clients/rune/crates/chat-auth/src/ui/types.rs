use chat_ui::theme::ChatTokens;

use crate::controller::AuthController;

/// Auth screens rendered while signed out (Security renders once signed in).
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, Default, serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "snake_case")]
pub enum AuthScreen {
    #[default]
    Login,
    Register,
    VerifyEmail,
    ForgotPassword,
    ResetPassword,
    MfaChallenge,
    Restoring,
    Security,
}

impl AuthScreen {
    pub const fn key(self) -> &'static str {
        match self {
            Self::Login => "login",
            Self::Register => "register",
            Self::VerifyEmail => "verify-email",
            Self::ForgotPassword => "forgot-password",
            Self::ResetPassword => "reset-password",
            Self::MfaChallenge => "mfa-challenge",
            Self::Restoring => "restoring",
            Self::Security => "security",
        }
    }
}

/// Step-up factor choice shown in Security.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, Default, serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "snake_case")]
pub enum StepUpChoice {
    #[default]
    Password,
    Totp,
    RecoveryCode,
    Passkey,
}

impl StepUpChoice {
    pub const ALL: [Self; 4] = [
        Self::Password,
        Self::Totp,
        Self::RecoveryCode,
        Self::Passkey,
    ];

    pub const fn label(self) -> &'static str {
        match self {
            Self::Password => "Password",
            Self::Totp => "Authenticator code",
            Self::RecoveryCode => "Recovery code",
            Self::Passkey => "Passkey",
        }
    }
}

/// Where the currently displayed recovery codes came from.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, Default, serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "snake_case")]
pub enum RecoveryCodeSource {
    #[default]
    Enroll,
    Regenerate,
}

/// Host integration seam: exposes the controller and active design tokens.
pub trait AuthHost: 'static {
    fn auth(&self) -> &AuthController;
    fn auth_mut(&mut self) -> &mut AuthController;

    /// Active palette/theme tokens. Defaults to Discord for the system mode;
    /// hosts should override with their selected palette/theme mode.
    fn auth_tokens(&self, system_dark: bool) -> ChatTokens {
        ChatTokens::for_appearance(chat_ui::Palette::default(), system_dark)
    }
}

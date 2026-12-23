use chat_core::proto;
use prost_types::Timestamp;
use serde::{Deserialize, Serialize};

use crate::error::{AuthError, AuthErrorReason};

/// Timestamp → Unix epoch milliseconds (`0` when omitted).
pub fn timestamp_ms(ts: Option<&Timestamp>) -> i64 {
    ts.map(|t| t.seconds.saturating_mul(1000) + i64::from(t.nanos) / 1_000_000)
        .unwrap_or(0)
}

pub fn proto_ts(ms: i64) -> Option<Timestamp> {
    if ms == 0 {
        None
    } else {
        Some(Timestamp {
            seconds: ms.div_euclid(1000),
            nanos: (ms.rem_euclid(1000) * 1_000_000) as i32,
        })
    }
}

/// How the caller authenticated (`AuthMethod` enum).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthMethod {
    #[default]
    Unspecified,
    Password,
    Passkey,
    Oidc,
}

impl AuthMethod {
    pub fn from_proto(value: i32) -> Self {
        match proto::AuthMethod::try_from(value) {
            Ok(proto::AuthMethod::Password) => Self::Password,
            Ok(proto::AuthMethod::Passkey) => Self::Passkey,
            Ok(proto::AuthMethod::Oidc) => Self::Oidc,
            _ => Self::Unspecified,
        }
    }

    pub fn as_proto(self) -> i32 {
        match self {
            Self::Unspecified => proto::AuthMethod::Unspecified as i32,
            Self::Password => proto::AuthMethod::Password as i32,
            Self::Passkey => proto::AuthMethod::Passkey as i32,
            Self::Oidc => proto::AuthMethod::Oidc as i32,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Unspecified => "Unknown",
            Self::Password => "Password",
            Self::Passkey => "Passkey",
            Self::Oidc => "Single sign-on",
        }
    }
}

/// Second factor methods (`MfaMethod` enum).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MfaMethod {
    #[default]
    Unspecified,
    Totp,
    RecoveryCode,
}

impl MfaMethod {
    pub fn from_proto(value: i32) -> Self {
        match proto::MfaMethod::try_from(value) {
            Ok(proto::MfaMethod::Totp) => Self::Totp,
            Ok(proto::MfaMethod::RecoveryCode) => Self::RecoveryCode,
            _ => Self::Unspecified,
        }
    }

    pub fn as_proto(self) -> i32 {
        match self {
            Self::Unspecified => proto::MfaMethod::Unspecified as i32,
            Self::Totp => proto::MfaMethod::Totp as i32,
            Self::RecoveryCode => proto::MfaMethod::RecoveryCode as i32,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Unspecified => "Verification",
            Self::Totp => "Authenticator app",
            Self::RecoveryCode => "Recovery code",
        }
    }
}

/// Passkey assertion purpose.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PasskeyPurpose {
    Login,
    StepUp,
}

impl PasskeyPurpose {
    pub fn as_proto(self) -> i32 {
        match self {
            Self::Login => proto::PasskeyPurpose::Login as i32,
            Self::StepUp => proto::PasskeyPurpose::StepUp as i32,
        }
    }
}

/// Sign-in/security step-up proof submitted to `StepUp`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StepUpProof {
    Password { password: String },
    Totp { code: String },
    RecoveryCode { code: String },
}

impl StepUpProof {
    pub const fn label(&self) -> &'static str {
        match self {
            Self::Password { .. } => "Password",
            Self::Totp { .. } => "Authenticator app",
            Self::RecoveryCode { .. } => "Recovery code",
        }
    }
}

/// Own user profile (`GetMe` / `SessionGrant.user`).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct AuthUser {
    pub id: String,
    pub email: String,
    pub handle: String,
    pub display_name: String,
    pub email_verified: bool,
    pub mfa_enabled: bool,
    pub created_at_ms: i64,
}

impl AuthUser {
    pub fn from_proto(user: &proto::User) -> Self {
        Self {
            id: user.id.clone(),
            email: user.email.clone(),
            handle: user.handle.clone(),
            display_name: user.display_name.clone(),
            email_verified: user.email_verified,
            mfa_enabled: user.mfa_enabled,
            created_at_ms: timestamp_ms(user.created_at.as_ref()),
        }
    }

    pub fn initials(&self) -> String {
        let source = if self.display_name.trim().is_empty() {
            &self.handle
        } else {
            &self.display_name
        };
        let letters: String = source
            .split_whitespace()
            .filter_map(|part| part.chars().next())
            .take(2)
            .flat_map(char::to_uppercase)
            .collect();
        if letters.is_empty() {
            "#".into()
        } else {
            letters
        }
    }
}

/// Session grant issued by login / MFA / passkey / OIDC completion.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct SessionGrant {
    pub token: String,
    pub session_id: String,
    pub expires_at_ms: i64,
    pub user: AuthUser,
    pub auth_method: AuthMethod,
    pub mfa_verified: bool,
    pub email_verified: bool,
    pub step_up_expires_at_ms: i64,
}

impl From<proto::SessionGrant> for SessionGrant {
    fn from(grant: proto::SessionGrant) -> Self {
        let user = grant
            .user
            .as_ref()
            .map(AuthUser::from_proto)
            .unwrap_or_default();
        Self {
            token: grant.token,
            session_id: grant.session_id,
            expires_at_ms: timestamp_ms(grant.expires_at.as_ref()),
            user,
            auth_method: AuthMethod::from_proto(grant.auth_method),
            mfa_verified: grant.mfa_verified,
            email_verified: grant.email_verified,
            step_up_expires_at_ms: timestamp_ms(grant.step_up_expires_at.as_ref()),
        }
    }
}

impl From<&SessionGrant> for proto::SessionGrant {
    fn from(grant: &SessionGrant) -> Self {
        Self {
            token: grant.token.clone(),
            session_id: grant.session_id.clone(),
            expires_at: proto_ts(grant.expires_at_ms),
            user: Some(proto::User {
                id: grant.user.id.clone(),
                handle: grant.user.handle.clone(),
                display_name: grant.user.display_name.clone(),
                created_at: proto_ts(grant.user.created_at_ms),
                email: grant.user.email.clone(),
                email_verified: grant.user.email_verified,
                mfa_enabled: grant.user.mfa_enabled,
                ..Default::default()
            }),
            auth_method: grant.auth_method.as_proto(),
            mfa_verified: grant.mfa_verified,
            email_verified: grant.email_verified,
            step_up_expires_at: proto_ts(grant.step_up_expires_at_ms),
        }
    }
}

/// Pending MFA challenge returned when a login requires a second factor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MfaChallenge {
    pub challenge_token: String,
    pub expires_at_ms: i64,
    pub methods: Vec<MfaMethod>,
    /// Account email kept client-side only for display.
    pub email: String,
}

impl MfaChallenge {
    pub fn from_proto(challenge: proto::MfaChallenge, email: String) -> Self {
        Self {
            challenge_token: challenge.challenge_token,
            expires_at_ms: timestamp_ms(challenge.expires_at.as_ref()),
            methods: challenge
                .methods
                .into_iter()
                .map(MfaMethod::from_proto)
                .collect(),
            email,
        }
    }
}

/// Outcome of an auth attempt that may complete directly or ask for MFA.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuthOutcome {
    Session(SessionGrant),
    Mfa(MfaChallenge),
}

impl AuthOutcome {
    pub fn from_proto(result: proto::AuthResult, email: &str) -> Result<Self, AuthError> {
        match result.outcome {
            Some(proto::auth_result::Outcome::Session(grant)) => {
                Ok(Self::Session(SessionGrant::from(grant)))
            }
            Some(proto::auth_result::Outcome::Mfa(challenge)) => Ok(Self::Mfa(
                MfaChallenge::from_proto(challenge, email.to_owned()),
            )),
            None => Err(AuthError::new(AuthErrorReason::InvalidRequest)
                .with_message("auth result had no outcome")),
        }
    }
}


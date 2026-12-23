use chat_core::proto;
use serde::{Deserialize, Serialize};

use super::types::{AuthMethod, AuthOutcome, AuthUser, SessionGrant, timestamp_ms};

/// Result of completing a passkey assertion.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PasskeyAssertionOutcome {
    Auth(AuthOutcome),
    StepUp { step_up_expires_at_ms: i64 },
}

/// WebAuthn registration ceremony start.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PasskeyCeremony {
    pub ceremony_id: String,
    pub public_key_options_json: String,
    pub expires_at_ms: i64,
}

/// WebAuthn assertion ceremony start.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PasskeyAssertionCeremony {
    pub ceremony_id: String,
    pub public_key_options_json: String,
    pub expires_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct PasskeyInfo {
    pub id: String,
    pub name: String,
    pub transports: Vec<String>,
    pub backup_eligible: bool,
    pub backup_state: bool,
    pub created_at_ms: i64,
    pub last_used_at_ms: i64,
}

impl From<proto::PasskeyInfo> for PasskeyInfo {
    fn from(info: proto::PasskeyInfo) -> Self {
        Self {
            id: info.id,
            name: info.name,
            transports: info.transports,
            backup_eligible: info.backup_eligible,
            backup_state: info.backup_state,
            created_at_ms: timestamp_ms(info.created_at.as_ref()),
            last_used_at_ms: timestamp_ms(info.last_used_at.as_ref()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct IdentityInfo {
    pub provider: String,
    pub email: String,
    pub email_verified: bool,
    pub created_at_ms: i64,
}

impl From<proto::IdentityInfo> for IdentityInfo {
    fn from(info: proto::IdentityInfo) -> Self {
        Self {
            provider: info.provider,
            email: info.email,
            email_verified: info.email_verified,
            created_at_ms: timestamp_ms(info.created_at.as_ref()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct OidcProvider {
    pub id: String,
    pub display_name: String,
}

impl From<proto::OidcProviderInfo> for OidcProvider {
    fn from(info: proto::OidcProviderInfo) -> Self {
        Self {
            id: info.id,
            display_name: info.display_name,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct MfaStatus {
    pub totp_enabled: bool,
    pub recovery_codes_remaining: u32,
    pub step_up_expires_at_ms: i64,
}

impl From<proto::MfaStatus> for MfaStatus {
    fn from(status: proto::MfaStatus) -> Self {
        Self {
            totp_enabled: status.totp_enabled,
            recovery_codes_remaining: status.recovery_codes_remaining,
            step_up_expires_at_ms: timestamp_ms(status.step_up_expires_at.as_ref()),
        }
    }
}

/// TOTP enrollment start (otpauth URI + manual base32 secret).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TotpEnrollment {
    pub ceremony_id: String,
    pub otpauth_uri: String,
    pub secret_base32: String,
    pub expires_at_ms: i64,
}

impl From<proto::BeginTotpEnrollmentResponse> for TotpEnrollment {
    fn from(res: proto::BeginTotpEnrollmentResponse) -> Self {
        Self {
            ceremony_id: res.ceremony_id,
            otpauth_uri: res.otpauth_uri,
            secret_base32: res.secret_base32,
            expires_at_ms: timestamp_ms(res.expires_at.as_ref()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct SessionInfo {
    pub id: String,
    pub device_id: String,
    pub device_name: String,
    pub user_agent: String,
    pub auth_method: AuthMethod,
    pub mfa_verified: bool,
    pub created_at_ms: i64,
    pub last_used_at_ms: i64,
    pub expires_at_ms: i64,
    pub current: bool,
}

impl From<proto::SessionInfo> for SessionInfo {
    fn from(info: proto::SessionInfo) -> Self {
        Self {
            id: info.id,
            device_id: info.device_id,
            device_name: info.device_name,
            user_agent: info.user_agent,
            auth_method: AuthMethod::from_proto(info.auth_method),
            mfa_verified: info.mfa_verified,
            created_at_ms: timestamp_ms(info.created_at.as_ref()),
            last_used_at_ms: timestamp_ms(info.last_used_at.as_ref()),
            expires_at_ms: timestamp_ms(info.expires_at.as_ref()),
            current: info.current,
        }
    }
}

/// Overview backing the Security panel.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct SecurityOverview {
    pub user: AuthUser,
    pub mfa: MfaStatus,
    pub passkeys: Vec<PasskeyInfo>,
    pub sessions: Vec<SessionInfo>,
    pub identities: Vec<IdentityInfo>,
    pub providers: Vec<OidcProvider>,
    pub step_up_expires_at_ms: Option<i64>,
}

/// Authentication snapshot (serializable, persisted token excluded).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct AuthSnapshot {
    pub user: Option<AuthUser>,
    pub session_id: Option<String>,
    pub auth_method: AuthMethod,
    pub expires_at_ms: Option<i64>,
    pub step_up_expires_at_ms: Option<i64>,
    pub email_verified: bool,
    pub mfa_verified: bool,
}

impl AuthSnapshot {
    pub fn is_authenticated(&self) -> bool {
        self.user.is_some()
    }

    pub fn from_grant(grant: &SessionGrant) -> Self {
        Self {
            user: Some(grant.user.clone()),
            session_id: Some(grant.session_id.clone()),
            auth_method: grant.auth_method,
            expires_at_ms: Some(grant.expires_at_ms),
            step_up_expires_at_ms: Some(grant.step_up_expires_at_ms).filter(|v| *v > 0),
            email_verified: grant.email_verified,
            mfa_verified: grant.mfa_verified,
        }
    }
}

/// Fresh-auth remaining time; `None` when expired or unknown.
pub fn step_up_remaining_ms(expires_at_ms: Option<i64>, now_ms: i64) -> Option<i64> {
    let expires = expires_at_ms?;
    if expires > now_ms {
        Some(expires - now_ms)
    } else {
        None
    }
}

/// Login failure backoff after 5 failures in a 15-minute window (cap 30 s).
pub fn login_failure_delay_ms(failures: u32) -> u64 {
    if failures < crate::constants::LOGIN_FAILURE_LIMIT {
        return 0;
    }
    let exp = failures - crate::constants::LOGIN_FAILURE_LIMIT;
    (1000u64.saturating_mul(1u64 << exp.min(5))).min(30_000)
}

pub fn failure_window_active(first_failure_at_ms: i64, now_ms: i64) -> bool {
    now_ms.saturating_sub(first_failure_at_ms) < crate::constants::LOGIN_FAILURE_WINDOW_MS
}

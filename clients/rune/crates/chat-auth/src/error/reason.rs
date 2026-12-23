use std::fmt;

use serde::{Deserialize, Serialize};

/// Machine-stable auth failure reasons (serialized snake_case).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthErrorReason {
    InvalidEmail,
    InvalidPassword,
    InvalidHandle,
    InvalidDisplayName,
    InvalidPasskeyName,
    InvalidCode,
    InvalidToken,
    InvalidGrant,
    InvalidRequest,
    InvalidCredentials,
    InvalidCeremony,
    EmailNotVerified,
    EmailTaken,
    HandleTaken,
    StepUpRequired,
    RateLimited,
    Overloaded,
    Unavailable,
    MfaChallengeExpired,
    CeremonyExpired,
    PasskeyExists,
    PasskeyLimit,
    PasskeyUnsupported,
    PasskeyNotFound,
    PasskeyCounterInvalid,
    LastAuthMethod,
    IdentityLinkedElsewhere,
    IdentityNotLinked,
    OidcLinkRequired,
    OidcProviderUnavailable,
    OidcFailed,
    SessionExpired,
    SessionRevoked,
    Unauthenticated,
    PermissionDenied,
    Conflict,
    NotFound,
    AlreadyExists,
    FailedPrecondition,
    InvalidArgument,
    NotImplemented,
    Internal,
    Unknown,
}

impl AuthErrorReason {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::InvalidEmail => "invalid_email",
            Self::InvalidPassword => "invalid_password",
            Self::InvalidHandle => "invalid_handle",
            Self::InvalidDisplayName => "invalid_display_name",
            Self::InvalidPasskeyName => "invalid_passkey_name",
            Self::InvalidCode => "invalid_code",
            Self::InvalidToken => "invalid_token",
            Self::InvalidGrant => "invalid_grant",
            Self::InvalidRequest => "invalid_request",
            Self::InvalidCredentials => "invalid_credentials",
            Self::InvalidCeremony => "invalid_ceremony",
            Self::EmailNotVerified => "email_not_verified",
            Self::EmailTaken => "email_taken",
            Self::HandleTaken => "handle_taken",
            Self::StepUpRequired => "step_up_required",
            Self::RateLimited => "rate_limited",
            Self::Overloaded => "overloaded",
            Self::Unavailable => "unavailable",
            Self::MfaChallengeExpired => "mfa_challenge_expired",
            Self::CeremonyExpired => "ceremony_expired",
            Self::PasskeyExists => "passkey_exists",
            Self::PasskeyLimit => "passkey_limit",
            Self::PasskeyUnsupported => "passkey_unsupported",
            Self::PasskeyNotFound => "passkey_not_found",
            Self::PasskeyCounterInvalid => "passkey_counter_invalid",
            Self::LastAuthMethod => "last_auth_method",
            Self::IdentityLinkedElsewhere => "identity_linked_elsewhere",
            Self::IdentityNotLinked => "identity_not_linked",
            Self::OidcLinkRequired => "oidc_link_required",
            Self::OidcProviderUnavailable => "oidc_provider_unavailable",
            Self::OidcFailed => "oidc_failed",
            Self::SessionExpired => "session_expired",
            Self::SessionRevoked => "session_revoked",
            Self::Unauthenticated => "unauthenticated",
            Self::PermissionDenied => "permission_denied",
            Self::Conflict => "conflict",
            Self::NotFound => "not_found",
            Self::AlreadyExists => "already_exists",
            Self::FailedPrecondition => "failed_precondition",
            Self::InvalidArgument => "invalid_argument",
            Self::NotImplemented => "not_implemented",
            Self::Internal => "internal",
            Self::Unknown => "unknown",
        }
    }

    /// Map a server `ErrorInfo.reason` (or client validation reason) onto the
    /// stable client reason set. Unknown reasons keep `Unknown` so the UI
    /// falls back to generic retry copy.
    pub fn from_reason(reason: &str) -> Self {
        match reason {
            "invalid_email" => Self::InvalidEmail,
            "invalid_password" | "weak_password" => Self::InvalidPassword,
            "invalid_handle" => Self::InvalidHandle,
            "invalid_display_name" => Self::InvalidDisplayName,
            "invalid_passkey_name" | "invalid_name" => Self::InvalidPasskeyName,
            "invalid_code" => Self::InvalidCode,
            "invalid_token" => Self::InvalidToken,
            "invalid_grant" => Self::InvalidGrant,
            "invalid_request" => Self::InvalidRequest,
            "invalid_credentials" => Self::InvalidCredentials,
            "invalid_ceremony" | "invalid_credential" => Self::InvalidCeremony,
            "email_not_verified" => Self::EmailNotVerified,
            "email_taken" | "email_exists" => Self::EmailTaken,
            "handle_taken" | "handle_exists" => Self::HandleTaken,
            "step_up_required" => Self::StepUpRequired,
            "rate_limited" | "too_many_requests" | "too_many_attempts" => Self::RateLimited,
            "overloaded" => Self::Overloaded,
            "unavailable" | "storage_unavailable" => Self::Unavailable,
            "mfa_challenge_expired" => Self::MfaChallengeExpired,
            "ceremony_expired" => Self::CeremonyExpired,
            "passkey_exists" | "credential_exists" => Self::PasskeyExists,
            "passkey_limit" | "passkey_limit_reached" => Self::PasskeyLimit,
            "passkey_unsupported" | "no_passkey" => Self::PasskeyUnsupported,
            "passkey_not_found" => Self::PasskeyNotFound,
            "passkey_counter_invalid" => Self::PasskeyCounterInvalid,
            "last_auth_method" | "last_factor" => Self::LastAuthMethod,
            "identity_linked_elsewhere" => Self::IdentityLinkedElsewhere,
            "identity_not_linked" | "identity_not_found" => Self::IdentityNotLinked,
            "oidc_link_required" => Self::OidcLinkRequired,
            "oidc_provider_unavailable" => Self::OidcProviderUnavailable,
            "oidc_failed" | "oidc_email_missing" => Self::OidcFailed,
            "session_expired" => Self::SessionExpired,
            "session_revoked" => Self::SessionRevoked,
            "unauthenticated" => Self::Unauthenticated,
            "permission_denied" => Self::PermissionDenied,
            "conflict" | "aborted" | "version_conflict" => Self::Conflict,
            "not_found" | "session_not_found" => Self::NotFound,
            "already_exists" => Self::AlreadyExists,
            "failed_precondition" => Self::FailedPrecondition,
            "invalid_argument" | "unsupported_value" => Self::InvalidArgument,
            "not_implemented" => Self::NotImplemented,
            "internal" => Self::Internal,
            _ => Self::Unknown,
        }
    }

    /// Calm user-facing title (never raw error codes).
    pub const fn title(self) -> &'static str {
        match self {
            Self::InvalidEmail => "Check your email address",
            Self::InvalidPassword => "Check your password",
            Self::InvalidHandle => "Check your handle",
            Self::InvalidDisplayName => "Check your display name",
            Self::InvalidPasskeyName => "Check the passkey name",
            Self::InvalidCode => "That code didn’t work",
            Self::InvalidToken | Self::InvalidGrant => "That link or code is no longer valid",
            Self::InvalidRequest => "Check the details and try again",
            Self::InvalidCredentials => "Email or password doesn’t match",
            Self::InvalidCeremony => "That prompt is no longer valid",
            Self::EmailNotVerified => "Verify your email first",
            Self::EmailTaken => "That email can’t be used",
            Self::HandleTaken => "That handle is taken",
            Self::StepUpRequired => "Confirm it’s you to continue",
            Self::RateLimited => "Too many attempts",
            Self::Overloaded | Self::Unavailable => "Chat is temporarily unavailable",
            Self::MfaChallengeExpired => "That verification timed out",
            Self::CeremonyExpired => "This prompt expired",
            Self::PasskeyExists => "That passkey is already added",
            Self::PasskeyLimit => "Passkey limit reached",
            Self::PasskeyUnsupported => "Passkeys aren’t available here",
            Self::PasskeyNotFound | Self::NotFound => "We couldn’t find that",
            Self::PasskeyCounterInvalid => "That passkey couldn’t be verified",
            Self::LastAuthMethod => "Keep at least one way to sign in",
            Self::IdentityLinkedElsewhere => "That account is already linked",
            Self::IdentityNotLinked => "That account isn’t linked",
            Self::OidcLinkRequired => "Sign in with your password first",
            Self::OidcProviderUnavailable => "This sign-in provider is unavailable",
            Self::OidcFailed => "Single sign-on wasn’t completed",
            Self::SessionExpired => "Your session ended",
            Self::SessionRevoked => "This session was signed out",
            Self::Unauthenticated => "Sign in to continue",
            Self::PermissionDenied => "You don’t have access to that",
            Self::Conflict => "Something changed while you were working",
            Self::AlreadyExists => "That already exists",
            Self::FailedPrecondition => "This action isn’t available yet",
            Self::InvalidArgument => "Check the details and try again",
            Self::NotImplemented => "This isn’t available yet",
            Self::Internal => "Something went wrong",
            Self::Unknown => "Something went wrong",
        }
    }

    /// Supporting calm copy (no implementation details).
    pub const fn detail(self) -> &'static str {
        match self {
            Self::InvalidEmail => "Use a complete address like you@example.com.",
            Self::InvalidPassword => {
                "Passwords need 12–128 characters. Length matters more than symbols."
            }
            Self::InvalidHandle => {
                "Use 3–32 lowercase letters, numbers or underscores; it cannot start or end with an underscore."
            }
            Self::InvalidDisplayName | Self::InvalidPasskeyName => {
                "Use 1–64 characters without control characters."
            }
            Self::InvalidCode => "Check the code and try again.",
            Self::InvalidToken | Self::InvalidGrant => {
                "Request a fresh link or code and try again."
            }
            Self::InvalidRequest | Self::InvalidArgument => "Check the details and try again.",
            Self::InvalidCredentials => {
                "The email and password don’t match. We don’t say which was wrong."
            }
            Self::InvalidCeremony => "Start again to get a fresh prompt.",
            Self::EmailNotVerified => "Open the verification link we sent, or request a new one.",
            Self::EmailTaken | Self::HandleTaken => "Try signing in or choose another one.",
            Self::StepUpRequired => "Enter a fresh factor to unlock sensitive changes.",
            Self::RateLimited => {
                "Too many attempts in a short time. Wait a little before trying again."
            }
            Self::Overloaded | Self::Unavailable => "Try again in a moment.",
            Self::MfaChallengeExpired => "Sign in again to get a fresh challenge.",
            Self::CeremonyExpired => "Start again to get a fresh one.",
            Self::PasskeyExists => {
                "This device or security key is already registered on your account."
            }
            Self::PasskeyLimit => {
                "You can keep up to 10 passkeys. Remove one you no longer use first."
            }
            Self::PasskeyUnsupported => {
                "This device or connection can’t use passkeys. Try another sign-in method."
            }
            Self::PasskeyNotFound | Self::NotFound => {
                "It may have been removed. Refresh and try again."
            }
            Self::PasskeyCounterInvalid => "Try again or use another sign-in method.",
            Self::LastAuthMethod => "Add another method before removing your last one.",
            Self::IdentityLinkedElsewhere => {
                "It’s connected to a different Fast Chat account. Unlink it there first."
            }
            Self::IdentityNotLinked => {
                "It may already have been disconnected. Refresh and try again."
            }
            Self::OidcLinkRequired => {
                "This email already has an account. Sign in, then connect single sign-on from Security."
            }
            Self::OidcProviderUnavailable => "Try again shortly or use another method.",
            Self::OidcFailed => {
                "The provider cancelled or couldn’t confirm. Try again or use another sign-in method."
            }
            Self::SessionExpired => "Sign in again to continue.",
            Self::SessionRevoked => "Sign in again to continue.",
            Self::Unauthenticated => "Your session is missing or has ended.",
            Self::PermissionDenied => "Ask an owner or admin if you need access.",
            Self::Conflict => "Refresh and try again.",
            Self::AlreadyExists => "Refresh and try again.",
            Self::FailedPrecondition => "Start again or use another method.",
            Self::NotImplemented => "This feature isn’t available in this build yet.",
            Self::Internal | Self::Unknown => "Try again in a moment.",
        }
    }

    /// Whether a failure must clear local auth state and return to sign-in.
    pub const fn ends_session(self) -> bool {
        matches!(
            self,
            Self::SessionExpired
                | Self::SessionRevoked
                | Self::InvalidToken
                | Self::Unauthenticated
        )
    }

    /// Reasons where a transport/transient failure must never discard the
    /// locally saved (still possibly valid) session token.
    pub const fn is_transient(self) -> bool {
        matches!(
            self,
            Self::Unavailable
                | Self::Overloaded
                | Self::RateLimited
                | Self::Internal
                | Self::Unknown
        )
    }

    pub const fn needs_step_up(self) -> bool {
        matches!(self, Self::StepUpRequired)
    }
}

impl fmt::Display for AuthErrorReason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

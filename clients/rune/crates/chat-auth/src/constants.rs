//! Auth limits and time windows from `docs/10-limits-and-errors.md` §3.1 and
//! `docs/12-auth-and-security.md`. Mirrors `clients/web/src/core/auth/constants.ts`.

/// Handle length bounds (inclusive).
pub const HANDLE_MIN: usize = 3;
pub const HANDLE_MAX: usize = 32;

/// Display name and passkey label bounds (Unicode code points, inclusive).
pub const DISPLAY_NAME_MAX: usize = 64;
pub const PASSKEY_NAME_MAX: usize = 48;

/// Email bounds (UTF-8 bytes, inclusive).
pub const EMAIL_MIN_BYTES: usize = 3;
pub const EMAIL_MAX_BYTES: usize = 254;

/// Password bounds (UTF-8 bytes, inclusive; never trimmed).
pub const PASSWORD_MIN_BYTES: usize = 12;
pub const PASSWORD_MAX_BYTES: usize = 128;

/// TOTP parameters (RFC 6238/4226): 6 digits, 30 s step, ±1 step window.
pub const TOTP_DIGITS: usize = 6;
pub const TOTP_STEP_SECONDS: u64 = 30;

/// Recovery code redemption: 10 codes per set, once each.
pub const RECOVERY_CODE_COUNT: usize = 10;

/// Device ids: `1..=64` chars `[A-Za-z0-9_-]`.
pub const DEVICE_ID_MAX: usize = 64;

/// Security policy limits surfaced in UI copy.
pub const MAX_MFA_ATTEMPTS: u32 = 5;
pub const MAX_PASSKEYS: usize = 10;
pub const MAX_SESSIONS: usize = 10;
pub const LOGIN_FAILURE_LIMIT: u32 = 5;
pub const LOGIN_FAILURE_WINDOW_MS: i64 = 15 * 60 * 1000;

/// Fresh-auth step-up window: 5 minutes.
pub const STEP_UP_WINDOW_MS: i64 = 5 * 60 * 1000;
/// MFA challenge TTL: 5 minutes.
pub const MFA_CHALLENGE_TTL_MS: i64 = 5 * 60 * 1000;
/// TOTP enrollment ceremony TTL: 10 minutes.
pub const TOTP_ENROLLMENT_TTL_MS: i64 = 10 * 60 * 1000;
/// Passkey ceremony TTL: 5 minutes.
pub const PASSKEY_CEREMONY_TTL_MS: i64 = 5 * 60 * 1000;
/// OIDC ceremony TTL: 10 minutes.
pub const OIDC_CEREMONY_TTL_MS: i64 = 10 * 60 * 1000;
/// OIDC one-time auth code TTL: 60 seconds.
pub const AUTH_CODE_TTL_MS: i64 = 60 * 1000;
/// Email verification token TTL: 24 hours.
pub const EMAIL_TOKEN_TTL_MS: i64 = 24 * 60 * 60 * 1000;
/// Password reset token TTL: 30 minutes.
pub const RESET_TOKEN_TTL_MS: i64 = 30 * 60 * 1000;
/// Sliding session TTL: 30 days.
pub const SESSION_TTL_MS: i64 = 30 * 24 * 60 * 60 * 1000;

/// Handles reserved for product/system surfaces (lowercase, sorted).
pub const RESERVED_HANDLES: &[&str] = &[
    "admin",
    "administrator",
    "api",
    "auth",
    "bot",
    "chat",
    "fastchat",
    "help",
    "login",
    "me",
    "mod",
    "moderator",
    "null",
    "register",
    "root",
    "security",
    "settings",
    "staff",
    "support",
    "system",
    "undefined",
];

/// Default native loopback path used for OIDC redirects.
pub const OIDC_LOOPBACK_PATH: &str = "/callback";
/// Default OIDC callback wait timeout.
pub const OIDC_CALLBACK_TIMEOUT_MS: u64 = 180_000;

pub fn is_reserved_handle(value: &str) -> bool {
    RESERVED_HANDLES.binary_search(&value).is_ok()
}

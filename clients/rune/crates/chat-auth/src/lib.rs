//! Fast Chat native auth, session and security domain (Rune desktop + mobile).
//!
//! ## Integration (root shell)
//!
//! 1. Build a [`RpcAuthBackend`] from `chat_core::ChatRpc` (or a custom
//!    [`AuthBackend`] for tests).
//! 2. Keep one [`AuthController`] in `AppState`; share the app's
//!    `SessionManager` and `chat_platform::BrowserAuthService`.
//! 3. Implement [`AuthHost`] on `AppState` (exposes `&AuthController` +
//!    palette tokens) and render [`view`] when signed out or on the security
//!    screen.
//! 4. Wire the async bridge in `AppSpec`:
//!    `spec.setup = Some(|s, waker| s.auth.set_waker(waker));`
//!    `spec.poll = Some(|s, _, tx| { let changed = s.auth.poll(); if changed { tx.instant(); } changed });`
//! 5. At boot dispatch [`AuthAction::Start`] (restores a persisted session
//!    via `SessionService.GetMe` or loads OIDC providers), and forward
//!    `chat_platform::LifecycleService::take_pending_uri()` deep links to
//!    [`AuthAction::OidcCallback`].
//!
//! Tokens are opaque `ct1_...` bytes stored only through
//! `chat_core::SessionManager` (`SecretStore`); passwords, TOTP codes, recovery
//! codes and WebAuthn responses are never persisted or logged.
//!
//! ## Real RPC surface
//!
//! `AuthService`: RegisterEmail, LoginEmail, VerifyEmail,
//! ResendVerificationEmail, RequestPasswordReset, ResetPassword,
//! ChangePassword, Begin/FinishPasskeyRegistration,
//! Begin/FinishPasskeyAssertion, List/DeletePasskey, ListOidcProviders,
//! ExchangeAuthCode, BeginOidcLink, UnlinkOidcIdentity, ListIdentities,
//! CompleteMfa, GetMfaStatus, Begin/ConfirmTotpEnrollment, DisableTotp,
//! RegenerateRecoveryCodes, StepUp.
//!
//! `SessionService`: GetMe, RefreshSession, Logout, LogoutAll, ListSessions,
//! RevokeSession.
//!
//! Not owned here: `SessionService.GetPreferences`/`UpdatePreferences`
//! (settings crate), realtime token minting, WebAuthn/authenticator
//! attestation (hosts supply a [`webauthn::WebAuthnBridge`]; without one the
//! controller returns `passkey_unsupported`).

pub mod backend;
pub mod constants;
pub mod controller;
pub mod error;
pub mod model;
pub mod oidc;
pub mod ui;
pub mod validation;
pub mod webauthn;

pub use crate::backend::{AuthBackend, RpcAuthBackend};
pub use crate::controller::{
    AuthAction, AuthController, AuthState, AuthStatus, AuthUiState, now_ms,
};
pub use crate::error::{AuthError, AuthErrorReason, format_wait, map_code, map_status};
pub use crate::model::{
    AuthMethod, AuthOutcome, AuthSnapshot, AuthUser, IdentityInfo, MfaChallenge, MfaMethod,
    MfaStatus, OidcProvider, PasskeyAssertionCeremony, PasskeyAssertionOutcome, PasskeyCeremony,
    PasskeyInfo, PasskeyPurpose, SecurityOverview, SessionGrant, SessionInfo, StepUpProof,
    TotpEnrollment, failure_window_active, login_failure_delay_ms, step_up_remaining_ms,
};
pub use crate::oidc::{
    CallbackCancel, CallbackListener, OidcCallback, OidcIntent, is_auth_callback_uri,
    oidc_login_start_url, parse_oidc_callback, validate_callback_origin,
    validate_deep_link_callback, validate_provider_id, validate_redirect_uri,
    validate_start_url_str, with_link_redirect,
};
pub use crate::ui::{AuthHost, AuthScreen, RecoveryCodeSource, StepUpChoice, view};
pub use crate::validation::{
    AuthField, PasswordStrength, default_device_name, digits_only, generate_device_id,
    is_totp_code_format, mask_email, normalize_device_name, normalize_display_name,
    normalize_email, normalize_handle, password_strength, suggest_handle, validate_device_id,
    validate_display_name, validate_email, validate_handle, validate_passkey_name,
    validate_password, validate_reset_token,
};
pub use crate::webauthn::{WebAuthnBridge, validate_credential_json, validate_public_key_options};

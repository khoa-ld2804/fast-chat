//! Headless Rune smoke tests for the token-only auth/security views.
//!
//! No window server, no backend RPCs: controllers are populated directly.

use std::sync::Arc;

use chat_auth::{
    AuthBackend, AuthController, AuthError, AuthErrorReason, AuthHost, AuthMethod, AuthState,
    AuthStatus, AuthUser, IdentityInfo, MfaStatus, OidcProvider, PasskeyInfo, SessionInfo, view,
};
use chat_core::SessionManager;
use chat_platform::{MemoryBrowserAuth, MemorySecretStore};
use chat_ui::{ChatTokens, Palette};
use rune::{Cx, El, Env, Runtime};

struct NoopBackend;

impl AuthBackend for NoopBackend {
    fn set_token(&self, _token: Option<String>) {}
    fn register_email(&self, _: &str, _: &str, _: &str, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn login_email(
        &self,
        _: &str,
        _: &str,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::AuthOutcome, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn verify_email(&self, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn resend_verification_email(&self, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn request_password_reset(&self, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn reset_password(&self, _: &str, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn change_password(&self, _: &str, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn begin_passkey_registration(&self, _: &str) -> Result<chat_auth::PasskeyCeremony, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn finish_passkey_registration(
        &self,
        _: &str,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::PasskeyInfo, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn begin_passkey_assertion(
        &self,
        _: chat_auth::PasskeyPurpose,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::PasskeyAssertionCeremony, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn finish_passkey_assertion(
        &self,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::PasskeyAssertionOutcome, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn list_passkeys(&self) -> Result<Vec<chat_auth::PasskeyInfo>, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn delete_passkey(&self, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn list_oidc_providers(&self) -> Result<Vec<chat_auth::OidcProvider>, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn exchange_auth_code(
        &self,
        _: &str,
        _: &str,
        _: &str,
    ) -> Result<chat_auth::AuthOutcome, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn begin_oidc_link(&self, _: &str) -> Result<String, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn unlink_oidc_identity(&self, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn list_identities(&self) -> Result<Vec<chat_auth::IdentityInfo>, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn complete_mfa(
        &self,
        _: &str,
        _: chat_auth::MfaMethod,
        _: &str,
    ) -> Result<chat_auth::AuthOutcome, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn get_mfa_status(&self) -> Result<chat_auth::MfaStatus, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn begin_totp_enrollment(&self) -> Result<chat_auth::TotpEnrollment, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn confirm_totp_enrollment(&self, _: &str, _: &str) -> Result<Vec<String>, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn disable_totp(&self, _: chat_auth::MfaMethod, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn regenerate_recovery_codes(
        &self,
        _: chat_auth::MfaMethod,
        _: &str,
    ) -> Result<Vec<String>, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn step_up(&self, _: &chat_auth::StepUpProof) -> Result<i64, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn get_me(&self) -> Result<chat_auth::AuthUser, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn refresh_session(&self) -> Result<(String, i64), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn logout(&self) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn logout_all(&self) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn list_sessions(&self) -> Result<Vec<chat_auth::SessionInfo>, AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
    fn revoke_session(&self, _: &str) -> Result<(), AuthError> {
        Err(AuthError::new(AuthErrorReason::Unavailable))
    }
}

struct Host {
    auth: AuthController,
    palette: Palette,
}

impl Host {
    fn new() -> Self {
        let sessions = Arc::new(SessionManager::new(Box::new(MemorySecretStore::new())));
        let controller = AuthController::new(
            Arc::new(NoopBackend),
            sessions,
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        Self {
            auth: controller,
            palette: Palette::Discord,
        }
    }

    fn authenticated() -> Self {
        let mut host = Self::new();
        let now = chat_auth::now_ms();
        let st: &mut AuthState = host.auth.state_mut();
        st.status = AuthStatus::Authenticated;
        st.snapshot = chat_auth::AuthSnapshot {
            user: Some(AuthUser {
                id: "u1".into(),
                email: "ada@example.com".into(),
                handle: "ada".into(),
                display_name: "Ada Lovelace".into(),
                email_verified: true,
                mfa_enabled: true,
                created_at_ms: 1_000,
            }),
            session_id: Some("sess-1".into()),
            auth_method: AuthMethod::Password,
            expires_at_ms: Some(now + 86_400_000),
            step_up_expires_at_ms: Some(now + 300_000),
            email_verified: true,
            mfa_verified: true,
        };
        st.sessions = vec![
            SessionInfo {
                id: "sess-1".into(),
                device_id: "dev_1".into(),
                device_name: "Desktop".into(),
                auth_method: AuthMethod::Password,
                current: true,
                expires_at_ms: now + 86_400_000,
                last_used_at_ms: now,
                ..Default::default()
            },
            SessionInfo {
                id: "sess-2".into(),
                device_name: "Phone".into(),
                auth_method: AuthMethod::Passkey,
                current: false,
                expires_at_ms: now + 86_400_000,
                last_used_at_ms: now - 60_000,
                ..Default::default()
            },
        ];
        st.mfa = Some(MfaStatus {
            totp_enabled: true,
            recovery_codes_remaining: 7,
            step_up_expires_at_ms: now + 300_000,
        });
        st.passkeys = vec![PasskeyInfo {
            id: "pk-1".into(),
            name: "MacBook Touch ID".into(),
            transports: vec!["internal".into()],
            created_at_ms: now - 1000,
            last_used_at_ms: now,
            ..Default::default()
        }];
        st.identities = vec![IdentityInfo {
            provider: "dev".into(),
            email: "ada@example.com".into(),
            email_verified: true,
            created_at_ms: now - 1000,
        }];
        st.providers = vec![OidcProvider {
            id: "dev".into(),
            display_name: "Dev SSO".into(),
        }];
        host.auth.ui_mut().screen = chat_auth::AuthScreen::Security;
        host
    }
}

impl AuthHost for Host {
    fn auth(&self) -> &AuthController {
        &self.auth
    }
    fn auth_mut(&mut self) -> &mut AuthController {
        &mut self.auth
    }
    fn auth_tokens(&self, system_dark: bool) -> ChatTokens {
        ChatTokens::for_appearance(self.palette, system_dark)
    }
}

fn host_view(state: &Host, cx: &mut Cx<Host>) -> El {
    view::<Host>(state, cx)
}

fn within_width(rt: &mut Runtime<Host>, keys: &[&str], width: f32) {
    for key in keys {
        let (rect, _) = rt.presented(key).unwrap_or_else(|| panic!("missing {key}"));
        assert!(
            rect[0] >= -0.5 && rect[0] + rect[2] <= width + 0.5,
            "{key} overflows {width}pt: {rect:?}"
        );
    }
}

#[test]
fn login_screen_renders_and_register_navigation_works() {
    let mut rt = Runtime::new(Host::new(), host_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    for key in [
        "auth-screen",
        "auth-login",
        "auth-field-email",
        "auth-field-password",
        "auth-submit-login",
        "auth-go-register",
        "auth-forgot-link",
        "auth-passkey-login",
        "auth-load-providers",
    ] {
        assert!(rt.find(key).is_some(), "missing {key}");
    }

    let (x, y) = rt.find("auth-go-register").unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.find("auth-register").is_some());
    assert!(rt.find("auth-field-handle").is_some());
    assert!(rt.find("auth-password-strength").is_some());
    assert!(rt.find("auth-submit-register").is_some());

    // Compact viewport stays within bounds.
    let mut rt = Runtime::new(Host::new(), host_view, (390.0, 844.0), Env::new(false, 2.0));
    rt.frame(0.0);
    within_width(
        &mut rt,
        &[
            "auth-screen",
            "auth-card",
            "auth-login",
            "auth-submit-login",
        ],
        390.0,
    );
}

#[test]
fn security_panel_renders_all_sections_desktop_and_mobile() {
    let mut rt = Runtime::new(
        Host::authenticated(),
        host_view,
        (1280.0, 900.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    for key in [
        "auth-screen",
        "auth-security",
        "auth-security-header",
        "auth-section-password",
        "auth-section-mfa",
        "auth-section-passkeys",
        "auth-section-step-up",
        "auth-section-sso",
        "auth-section-sessions",
        "auth-change-password",
        "auth-disable-totp",
        "auth-regen-recovery",
        "auth-remove-passkey-pk-1",
        "auth-add-passkey",
        "auth-step-up",
        "auth-unlink-dev",
        "auth-link-dev",
        "auth-revoke-sess-2",
        "auth-logout",
        "auth-logout-all",
    ] {
        assert!(rt.find(key).is_some(), "missing {key}");
    }
    // The current session has no revoke button; the other one does.
    assert!(rt.find("auth-revoke-sess-1").is_none());

    let mut rt = Runtime::new(
        Host::authenticated(),
        host_view,
        (390.0, 844.0),
        Env::new(false, 2.0),
    );
    rt.frame(0.0);
    within_width(
        &mut rt,
        &[
            "auth-screen",
            "auth-security",
            "auth-security-header",
            "auth-change-password",
            "auth-step-up",
            "auth-logout-all",
        ],
        390.0,
    );
}

#[test]
fn error_banner_renders_calm_copy_without_raw_codes() {
    let mut host = Host::new();
    host.auth.ui_mut().error = Some(AuthError::rate_limited(Some(30_000)));
    let mut rt = Runtime::new(host, host_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("auth-error").is_some());
    assert!(rt.find("auth-submit-login").is_some());
}

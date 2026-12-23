use std::sync::Arc;
use std::time::{Duration, Instant};

use chat_core::SessionManager;
use chat_platform::BrowserAuthService;
use rune::{Latest, Waker};

use crate::backend::AuthBackend;
use crate::oidc::*;
use crate::validation::*;
use crate::webauthn::WebAuthnBridge;

use super::command::Reply;
use super::state::{AuthState, AuthUiState, now_ms};

pub(super) struct PendingOidcFlow {
    pub(super) listener: CallbackListener,
    pub(super) link: bool,
    pub(super) deadline: Instant,
}

/// Upper bound for the async boot session read (locked keyring must fail
/// gracefully to sign-in instead of blocking launch).
pub(super) const RESTORE_TIMEOUT: Duration = Duration::from_millis(1000);

/// Owns state, forms, session persistence and the async RPC bridge.
pub struct AuthController {
    pub(super) backend: Arc<dyn AuthBackend>,
    pub(super) sessions: Arc<SessionManager>,
    pub(super) browser: Box<dyn BrowserAuthService>,
    pub(super) webauthn: Option<Arc<dyn WebAuthnBridge>>,
    pub(super) core_url: String,
    pub(super) web_callback_origin: Option<String>,
    pub(super) device_id: String,
    pub(super) device_name: String,
    pub(super) state: AuthState,
    pub(super) ui: AuthUiState,
    pub(super) latest: Latest<Reply>,
    pub(super) oidc_flow: Option<PendingOidcFlow>,
    pub(super) refresh_generation: u64,
    pub(super) refresh_in_flight: bool,
    pub(super) expired_refresh_attempted: bool,
    pub(super) resume_after_refresh: bool,
    pub(super) pending_logout_token: Option<String>,
    pub(super) logout_retries: u8,
}

impl AuthController {
    /// Build a controller. `browser_auth` is used for OIDC system-browser
    /// handoff; `sessions` owns persisted opaque tokens.
    pub fn new(
        backend: Arc<dyn AuthBackend>,
        sessions: Arc<SessionManager>,
        browser_auth: Box<dyn BrowserAuthService>,
        core_url: impl Into<String>,
    ) -> Self {
        Self {
            backend,
            sessions,
            browser: browser_auth,
            webauthn: None,
            core_url: core_url.into().trim_end_matches('/').to_owned(),
            web_callback_origin: None,
            device_id: generate_device_id(),
            device_name: default_device_name(),
            state: AuthState::default(),
            ui: AuthUiState::default(),
            latest: Latest::default(),
            oidc_flow: None,
            refresh_generation: 0,
            refresh_in_flight: false,
            expired_refresh_attempted: false,
            resume_after_refresh: false,
            pending_logout_token: None,
            logout_retries: 0,
        }
    }

    /// Attach a platform WebAuthn bridge. Without one passkey ceremonies
    /// report `passkey_unsupported` instead of faking completion.
    pub fn with_webauthn(mut self, bridge: Arc<dyn WebAuthnBridge>) -> Self {
        self.webauthn = Some(bridge);
        self
    }

    /// Configure the allowed HTTPS app origin for deep-link OIDC callbacks.
    pub fn with_web_callback_origin(mut self, origin: impl Into<String>) -> Self {
        self.web_callback_origin = Some(origin.into().trim_end_matches('/').to_owned());
        self
    }

    /// Whether a real WebAuthn ceremony runner is available.
    pub fn webauthn_available(&self) -> bool {
        self.webauthn.is_some()
    }

    /// True while any RPC/worker operation is pending.
    pub fn is_busy(&self) -> bool {
        self.ui.pending || self.state.pending || self.has_pending_reply()
    }

    /// Override device identity sent on login/MFA/passkey/OIDC calls.
    pub fn with_device(
        mut self,
        device_id: impl Into<String>,
        device_name: impl Into<String>,
    ) -> Self {
        let id = device_id.into();
        if validate_device_id(&id).is_ok() {
            self.device_id = id;
        }
        let name = normalize_device_name(&device_name.into());
        if !name.is_empty() {
            self.device_name = name;
        }
        self
    }

    pub fn state(&self) -> &AuthState {
        &self.state
    }

    pub fn state_mut(&mut self) -> &mut AuthState {
        &mut self.state
    }

    pub fn ui(&self) -> &AuthUiState {
        &self.ui
    }

    pub fn ui_mut(&mut self) -> &mut AuthUiState {
        &mut self.ui
    }

    pub fn device_id(&self) -> &str {
        &self.device_id
    }

    pub fn device_name(&self) -> &str {
        &self.device_name
    }

    /// Attach Rune's waker so async completions schedule a poll/frame.
    /// Host: `spec.setup = Some(|s, waker| s.auth.set_waker(waker));`
    pub fn set_waker(&self, waker: Waker) {
        self.latest.set_waker(waker);
    }

    /// Apply any landed worker reply on the UI thread. Host:
    /// `spec.poll = Some(|s, _, tx| { let changed = s.auth.poll(); if changed { tx.instant(); } changed })`.
    pub fn poll(&mut self) -> bool {
        self.poll_at(now_ms())
    }

    /// Poll replies plus timer-driven work (OIDC callback completion,
    /// automatic session refresh before expiry, best-effort logout retry).
    pub fn poll_at(&mut self, now_ms: i64) -> bool {
        let mut changed = false;
        while let Some(reply) = self.latest.take() {
            self.apply_reply(reply);
            changed = true;
        }
        if self.poll_oidc_flow() {
            changed = true;
        }
        if self.maybe_auto_refresh(now_ms) {
            changed = true;
        }
        if self.maybe_retry_logout() {
            changed = true;
        }
        changed
    }

    /// Whether a worker reply is still in flight or ready.
    pub fn has_pending_reply(&self) -> bool {
        self.latest.is_pending() || self.latest.has_ready()
    }


}

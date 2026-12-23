use super::*;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::command::{Reply, ReplyData, ReplyKind};
use super::core::RESTORE_TIMEOUT;

use crate::backend::AuthBackend;
use crate::constants::*;
use crate::error::{AuthError, AuthErrorReason};
use crate::model::*;
use crate::ui::{AuthScreen, RecoveryCodeSource, StepUpChoice};
use crate::validation::*;
use crate::webauthn::WebAuthnBridge;
use chat_core::SessionManager;
use chat_platform::{MemoryBrowserAuth, SecretStore};

    #[derive(Default)]
    struct MockState {
        calls: Vec<String>,
        fail: Option<AuthError>,
        fail_once: Option<AuthError>,
        last_token: Option<String>,
        login_outcome: Option<AuthOutcome>,
        complete_mfa_outcome: Option<AuthOutcome>,
    }

    struct MockBackend {
        state: Mutex<MockState>,
    }

    impl MockBackend {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                state: Mutex::new(MockState::default()),
            })
        }

        fn calls(&self) -> Vec<String> {
            self.state.lock().unwrap().calls.clone()
        }

        fn record(&self, call: impl Into<String>) -> Result<(), AuthError> {
            let mut st = self.state.lock().unwrap();
            st.calls.push(call.into());
            if let Some(err) = st.fail_once.take() {
                return Err(err);
            }
            if let Some(err) = st.fail.clone() {
                return Err(err);
            }
            Ok(())
        }
    }

    fn grant() -> SessionGrant {
        SessionGrant {
            token: "ct1_test_token".into(),
            session_id: "sess-1".into(),
            expires_at_ms: now_ms() + SESSION_TTL_MS,
            user: AuthUser {
                id: "u1".into(),
                email: "ada@example.com".into(),
                handle: "ada".into(),
                display_name: "Ada Lovelace".into(),
                email_verified: true,
                mfa_enabled: false,
                created_at_ms: 1_000,
            },
            auth_method: AuthMethod::Password,
            mfa_verified: false,
            email_verified: true,
            step_up_expires_at_ms: now_ms() + STEP_UP_WINDOW_MS,
        }
    }

    impl AuthBackend for MockBackend {
        fn set_token(&self, token: Option<String>) {
            self.state.lock().unwrap().last_token = token;
        }
        fn register_email(
            &self,
            email: &str,
            _password: &str,
            handle: &str,
            display_name: &str,
        ) -> Result<(), AuthError> {
            self.record(format!("register:{email}:{handle}:{display_name}"))
        }
        fn login_email(
            &self,
            email: &str,
            _password: &str,
            device_id: &str,
            _device_name: &str,
        ) -> Result<AuthOutcome, AuthError> {
            self.record(format!("login:{email}:{device_id}"))?;
            Ok(self
                .state
                .lock()
                .unwrap()
                .login_outcome
                .clone()
                .unwrap_or_else(|| AuthOutcome::Session(grant())))
        }
        fn verify_email(&self, token: &str) -> Result<(), AuthError> {
            self.record(format!("verify:{token}"))
        }
        fn resend_verification_email(&self, email: &str) -> Result<(), AuthError> {
            self.record(format!("resend:{email}"))
        }
        fn request_password_reset(&self, email: &str) -> Result<(), AuthError> {
            self.record(format!("forgot:{email}"))
        }
        fn reset_password(&self, token: &str, _new_password: &str) -> Result<(), AuthError> {
            self.record(format!("reset:{token}"))
        }
        fn change_password(
            &self,
            current_password: &str,
            _new_password: &str,
        ) -> Result<(), AuthError> {
            self.record(format!("change_password:{current_password}"))
        }
        fn begin_passkey_registration(&self, name: &str) -> Result<PasskeyCeremony, AuthError> {
            self.record(format!("begin_pk_reg:{name}"))?;
            Ok(PasskeyCeremony {
                ceremony_id: "pk-reg-1".into(),
                public_key_options_json: TEST_OPTIONS_REG.into(),
                expires_at_ms: now_ms() + PASSKEY_CEREMONY_TTL_MS,
            })
        }
        fn finish_passkey_registration(
            &self,
            ceremony_id: &str,
            credential_json: &str,
            name: &str,
        ) -> Result<PasskeyInfo, AuthError> {
            self.record(format!(
                "finish_pk_reg:{ceremony_id}:{credential_json}:{name}"
            ))?;
            Ok(PasskeyInfo {
                id: "pk-1".into(),
                name: name.into(),
                ..Default::default()
            })
        }
        fn begin_passkey_assertion(
            &self,
            purpose: PasskeyPurpose,
            _device_id: &str,
            _device_name: &str,
        ) -> Result<PasskeyAssertionCeremony, AuthError> {
            self.record(format!("begin_pk_assert:{purpose:?}"))?;
            Ok(PasskeyAssertionCeremony {
                ceremony_id: "pk-as-1".into(),
                public_key_options_json: TEST_OPTIONS_ASSERT.into(),
                expires_at_ms: now_ms() + PASSKEY_CEREMONY_TTL_MS,
            })
        }
        fn finish_passkey_assertion(
            &self,
            ceremony_id: &str,
            credential_json: &str,
        ) -> Result<PasskeyAssertionOutcome, AuthError> {
            self.record(format!("finish_pk_assert:{ceremony_id}:{credential_json}"))?;
            Ok(PasskeyAssertionOutcome::Auth(AuthOutcome::Session(grant())))
        }
        fn list_passkeys(&self) -> Result<Vec<PasskeyInfo>, AuthError> {
            self.record("list_passkeys")?;
            Ok(vec![])
        }
        fn delete_passkey(&self, passkey_id: &str) -> Result<(), AuthError> {
            self.record(format!("delete_passkey:{passkey_id}"))
        }
        fn list_oidc_providers(&self) -> Result<Vec<OidcProvider>, AuthError> {
            self.record("list_providers")?;
            Ok(vec![OidcProvider {
                id: "dev".into(),
                display_name: "Dev SSO".into(),
            }])
        }
        fn exchange_auth_code(
            &self,
            code: &str,
            device_id: &str,
            _device_name: &str,
        ) -> Result<AuthOutcome, AuthError> {
            self.record(format!("exchange:{code}:{device_id}"))?;
            Ok(AuthOutcome::Session(grant()))
        }
        fn begin_oidc_link(&self, provider_id: &str) -> Result<String, AuthError> {
            self.record(format!("begin_link:{provider_id}"))?;
            Ok(format!(
                "https://chat.example/auth/oidc/{provider_id}/start?intent=link&link_ticket=t1&redirect_uri=https%3A%2F%2Fchat.example%2Fsettings%2Fsecurity"
            ))
        }
        fn unlink_oidc_identity(&self, provider_id: &str) -> Result<(), AuthError> {
            self.record(format!("unlink:{provider_id}"))
        }
        fn list_identities(&self) -> Result<Vec<IdentityInfo>, AuthError> {
            self.record("list_identities")?;
            Ok(vec![])
        }
        fn complete_mfa(
            &self,
            challenge_token: &str,
            method: MfaMethod,
            code: &str,
        ) -> Result<AuthOutcome, AuthError> {
            self.record(format!("complete_mfa:{challenge_token}:{method:?}:{code}"))?;
            Ok(self
                .state
                .lock()
                .unwrap()
                .complete_mfa_outcome
                .clone()
                .unwrap_or_else(|| AuthOutcome::Session(grant())))
        }
        fn get_mfa_status(&self) -> Result<MfaStatus, AuthError> {
            self.record("get_mfa_status")?;
            Ok(MfaStatus {
                totp_enabled: true,
                recovery_codes_remaining: 8,
                step_up_expires_at_ms: now_ms() + STEP_UP_WINDOW_MS,
            })
        }
        fn begin_totp_enrollment(&self) -> Result<TotpEnrollment, AuthError> {
            self.record("begin_totp")?;
            Ok(TotpEnrollment {
                ceremony_id: "totp-1".into(),
                otpauth_uri: "otpauth://totp/Chat:ada@example.com?secret=ABC".into(),
                secret_base32: "ABC".into(),
                expires_at_ms: now_ms() + TOTP_ENROLLMENT_TTL_MS,
            })
        }
        fn confirm_totp_enrollment(
            &self,
            ceremony_id: &str,
            code: &str,
        ) -> Result<Vec<String>, AuthError> {
            self.record(format!("confirm_totp:{ceremony_id}:{code}"))?;
            Ok((0..10).map(|i| format!("ctr1_code{i}")).collect())
        }
        fn disable_totp(&self, method: MfaMethod, code: &str) -> Result<(), AuthError> {
            self.record(format!("disable_totp:{method:?}:{code}"))
        }
        fn regenerate_recovery_codes(
            &self,
            method: MfaMethod,
            code: &str,
        ) -> Result<Vec<String>, AuthError> {
            self.record(format!("regen:{method:?}:{code}"))?;
            Ok(vec!["ctr1_new".into()])
        }
        fn step_up(&self, proof: &StepUpProof) -> Result<i64, AuthError> {
            self.record(format!("step_up:{}", proof.label()))?;
            Ok(now_ms() + STEP_UP_WINDOW_MS)
        }
        fn get_me(&self) -> Result<AuthUser, AuthError> {
            self.record("get_me")?;
            Ok(grant().user)
        }
        fn refresh_session(&self) -> Result<(String, i64), AuthError> {
            self.record("refresh")?;
            Ok(("ct1_refreshed".into(), now_ms() + SESSION_TTL_MS))
        }
        fn logout(&self) -> Result<(), AuthError> {
            self.record("logout")
        }
        fn logout_all(&self) -> Result<(), AuthError> {
            self.record("logout_all")
        }
        fn list_sessions(&self) -> Result<Vec<SessionInfo>, AuthError> {
            self.record("list_sessions")?;
            Ok(vec![SessionInfo {
                id: "sess-1".into(),
                device_name: "Desktop".into(),
                auth_method: AuthMethod::Password,
                current: true,
                expires_at_ms: now_ms() + SESSION_TTL_MS,
                ..Default::default()
            }])
        }
        fn revoke_session(&self, session_id: &str) -> Result<(), AuthError> {
            self.record(format!("revoke:{session_id}"))
        }
    }

    const TEST_OPTIONS_REG: &str = r#"{"challenge":"Y2hhbGxlbmdl","rp":{"id":"chat.example","name":"Fast Chat"},"user":{"id":"dQ","name":"ada","displayName":"Ada"},"pubKeyCredParams":[{"type":"public-key","alg":-7}]}"#;
    const TEST_OPTIONS_ASSERT: &str =
        r#"{"challenge":"Y2hhbGxlbmdl","rpId":"chat.example","allowCredentials":[]}"#;
    const TEST_CRED_REG: &str = r#"{"id":"cred","rawId":"Y3JlZA","type":"public-key","response":{"clientDataJSON":"Y2Q","attestationObject":"YXR0"}}"#;
    const TEST_CRED_ASSERT: &str = r#"{"id":"cred","rawId":"Y3JlZA","type":"public-key","response":{"clientDataJSON":"Y2Q","authenticatorData":"YXV0","signature":"c2ln"}}"#;

    #[derive(Default)]
    struct MockWebAuthn {
        calls: Mutex<Vec<String>>,
    }

    impl WebAuthnBridge for MockWebAuthn {
        fn perform_ceremony(
            &self,
            ceremony_id: &str,
            options_json: &str,
        ) -> Result<String, AuthError> {
            self.calls
                .lock()
                .unwrap()
                .push(format!("{ceremony_id}:{options_json}"));
            if ceremony_id.starts_with("pk-reg") {
                Ok(TEST_CRED_REG.into())
            } else {
                Ok(TEST_CRED_ASSERT.into())
            }
        }
    }

    fn controller() -> (AuthController, Arc<MockBackend>, Arc<SessionManager>) {
        controller_with_webauthn(true)
    }

    fn controller_with_webauthn(
        with_webauthn: bool,
    ) -> (AuthController, Arc<MockBackend>, Arc<SessionManager>) {
        let backend = MockBackend::new();
        let sessions = Arc::new(SessionManager::new(Box::new(
            chat_platform::MemorySecretStore::new(),
        )));
        let mut ctrl = AuthController::new(
            backend.clone(),
            sessions.clone(),
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        if with_webauthn {
            ctrl = ctrl.with_webauthn(Arc::new(MockWebAuthn::default()));
        }
        (ctrl, backend, sessions)
    }

    fn settle(ctrl: &mut AuthController) {
        let deadline = std::time::Instant::now() + Duration::from_secs(3);
        loop {
            ctrl.poll();
            if !ctrl.has_pending_reply() && !ctrl.ui().pending && !ctrl.state().pending {
                break;
            }
            assert!(std::time::Instant::now() < deadline, "worker timed out");
            std::thread::sleep(Duration::from_millis(2));
        }
        ctrl.poll();
    }

include!("tests_flows.rs");
include!("tests_session.rs");

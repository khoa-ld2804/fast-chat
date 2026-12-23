    #[test]
    fn validation_blocks_rpc_and_sets_calm_error() {
        let (mut ctrl, backend, _sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "not-an-email");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "longenoughpassword");
        assert!(!ctrl.dispatch(AuthAction::SubmitLogin));
        assert!(backend.calls().is_empty());
        let err = ctrl.ui().error.as_ref().unwrap();
        assert_eq!(err.reason, AuthErrorReason::InvalidEmail);
        assert_eq!(err.field.as_deref(), Some("email"));
        let (title, _) = err.copy();
        assert!(title.contains("email"));
    }

    #[test]
    fn login_persists_grant_sets_token_and_loads_security() {
        let (mut ctrl, backend, sessions) = controller();
        ctrl.dispatch_blocking(AuthAction::LoadProviders, Duration::from_secs(2));
        assert_eq!(ctrl.state().providers.len(), 1);
        ctrl.ui_mut()
            .set_field(AuthField::Email, " Ada@Example.com ");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        assert!(ctrl.dispatch(AuthAction::SubmitLogin));
        assert!(ctrl.ui().pending);
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::Authenticated);
        assert_eq!(ctrl.state().user().unwrap().email, "ada@example.com");
        assert_eq!(
            backend.calls()[1],
            "login:ada@example.com:dev_".to_owned() + &ctrl.device_id()[4..]
        );
        assert_eq!(
            sessions.token().as_deref(),
            Some("ct1_test_token"),
            "opaque token persisted via SessionManager"
        );
        assert_eq!(
            backend.state.lock().unwrap().last_token.as_deref(),
            Some("ct1_test_token")
        );
        assert_eq!(ctrl.state().sessions.len(), 1);
        assert_eq!(ctrl.state().mfa_status().recovery_codes_remaining, 8);
        assert_eq!(ctrl.ui().screen, AuthScreen::Security);
        assert!(ctrl.ui().password.text.is_empty());
        assert!(ctrl.state().snapshot.step_up_expires_at_ms.is_some());

        // Restoring in a fresh manager reads the persisted token.
        let restored = sessions.restore(now_ms()).unwrap().unwrap();
        assert_eq!(restored.token, "ct1_test_token");
        assert_eq!(restored.session_id, "sess-1");
    }

    #[test]
    fn login_mfa_challenge_then_complete() {
        let (mut ctrl, backend, _sessions) = controller();
        {
            let mut st = backend.state.lock().unwrap();
            st.login_outcome = Some(AuthOutcome::Mfa(MfaChallenge {
                challenge_token: "chal-1".into(),
                expires_at_ms: now_ms() + MFA_CHALLENGE_TTL_MS,
                methods: vec![MfaMethod::Totp, MfaMethod::RecoveryCode],
                email: "ada@example.com".into(),
            }));
        }
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        assert!(ctrl.state().needs_mfa());
        assert_eq!(ctrl.ui().screen, AuthScreen::MfaChallenge);
        assert!(ctrl.state().user().is_none());

        // Invalid TOTP format rejected locally.
        ctrl.ui_mut().set_field(AuthField::Code, "12345");
        assert!(!ctrl.dispatch(AuthAction::SubmitMfa));
        assert_eq!(
            ctrl.ui().error.as_ref().unwrap().reason,
            AuthErrorReason::InvalidCode
        );
        ctrl.ui_mut().set_field(AuthField::Code, "123 456");
        assert!(ctrl.dispatch(AuthAction::SubmitMfa));
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::Authenticated);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| c == "complete_mfa:chal-1:Totp:123456")
        );
    }

    #[test]
    fn mfa_expired_failure_returns_to_login() {
        let (mut ctrl, backend, _sessions) = controller();
        {
            let mut st = backend.state.lock().unwrap();
            st.login_outcome = Some(AuthOutcome::Mfa(MfaChallenge {
                challenge_token: "chal-1".into(),
                expires_at_ms: now_ms(),
                methods: vec![MfaMethod::Totp],
                email: "ada@example.com".into(),
            }));
        }
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        backend.state.lock().unwrap().fail =
            Some(AuthError::new(AuthErrorReason::MfaChallengeExpired));
        ctrl.ui_mut().set_field(AuthField::Code, "123456");
        ctrl.dispatch(AuthAction::SubmitMfa);
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert_eq!(ctrl.ui().screen, AuthScreen::Login);
    }

    #[test]
    fn register_auto_suggests_handle_and_validates() {
        let (mut ctrl, backend, _sessions) = controller();
        ctrl.dispatch(AuthAction::Open(AuthScreen::Register));
        ctrl.ui_mut()
            .set_field(AuthField::Email, "new.user+tag@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        // auto-suggested handle from email local part
        assert!(ctrl.ui().handle.text.contains("new_user_tag"));
        ctrl.dispatch(AuthAction::SubmitRegister);
        settle(&mut ctrl);
        assert_eq!(ctrl.ui().screen, AuthScreen::VerifyEmail);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| c.starts_with("register:new.user+tag@example.com:new_user_tag"))
        );
        assert!(ctrl.ui().notice.as_ref().unwrap().contains("verify"));

        // Weak password rejected before RPC.
        let before = backend.calls().len();
        ctrl.dispatch(AuthAction::Open(AuthScreen::Register));
        ctrl.ui_mut().set_field(AuthField::Password, "short");
        assert!(!ctrl.dispatch(AuthAction::SubmitRegister));
        assert_eq!(backend.calls().len(), before);
    }

    #[test]
    fn verify_reset_and_change_password_flows() {
        let (mut ctrl, backend, _sessions) = controller();
        // Verify email
        ctrl.dispatch(AuthAction::Open(AuthScreen::VerifyEmail));
        ctrl.ui_mut().set_field(AuthField::VerifyToken, "vtok");
        assert!(ctrl.dispatch(AuthAction::SubmitVerifyEmail));
        settle(&mut ctrl);
        assert_eq!(ctrl.ui().screen, AuthScreen::Login);
        // Forgot password always shows neutral notice
        ctrl.dispatch(AuthAction::Open(AuthScreen::ForgotPassword));
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        assert!(ctrl.dispatch(AuthAction::SubmitForgotPassword));
        settle(&mut ctrl);
        assert!(
            ctrl.ui()
                .notice
                .as_ref()
                .unwrap()
                .contains("If that address")
        );
        // Reset password
        ctrl.dispatch(AuthAction::Open(AuthScreen::ResetPassword));
        ctrl.ui_mut().set_field(AuthField::ResetToken, "rtok");
        ctrl.ui_mut()
            .set_field(AuthField::NewPassword, "brand new passphrase");
        ctrl.ui_mut()
            .set_field(AuthField::PasswordConfirm, "brand new passphrase");
        assert!(ctrl.dispatch(AuthAction::SubmitResetPassword));
        settle(&mut ctrl);
        assert!(backend.calls().iter().any(|c| c == "reset:rtok"));
        assert_eq!(ctrl.ui().screen, AuthScreen::Login);

        // Login then change password with step-up-friendly mock
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        ctrl.ui_mut()
            .set_field(AuthField::CurrentPassword, "old password!"); // len ok
        ctrl.ui_mut()
            .set_field(AuthField::NewPassword, "new strong passphrase");
        ctrl.ui_mut()
            .set_field(AuthField::PasswordConfirm, "new strong passphrase");
        assert!(ctrl.dispatch(AuthAction::SubmitChangePassword));
        settle(&mut ctrl);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| c == "change_password:old password!")
        );
    }

    #[test]
    fn passkey_register_and_login_ceremonies() {
        let (mut ctrl, backend, _sessions) = controller();
        // login first
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        // register passkey: Begin auto-invokes the configured WebAuthn bridge
        // and finishes with the validated credential JSON.
        ctrl.ui_mut().set_field(AuthField::PasskeyName, "Work key");
        assert!(ctrl.dispatch(AuthAction::BeginPasskeyRegistration {
            name: String::new()
        }));
        settle(&mut ctrl);
        assert!(ctrl.ui().passkey_registration.is_none());
        assert!(backend.calls().iter().any(|c| c == "begin_pk_reg:Work key"));
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| *c == format!("finish_pk_reg:pk-reg-1:{TEST_CRED_REG}:Work key"))
        );

        // logout and passkey login
        ctrl.dispatch(AuthAction::Logout);
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert!(ctrl.dispatch(AuthAction::BeginPasskeyLogin));
        settle(&mut ctrl);
        assert!(ctrl.ui().passkey_assertion.is_none());
        assert_eq!(ctrl.state().status, AuthStatus::Authenticated);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| *c == format!("finish_pk_assert:pk-as-1:{TEST_CRED_ASSERT}"))
        );
    }

    #[test]
    fn passkey_without_bridge_reports_unsupported() {
        let (mut ctrl, backend, _sessions) = controller_with_webauthn(false);
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        assert!(!ctrl.dispatch(AuthAction::BeginPasskeyRegistration {
            name: String::new()
        }));
        // Rejected locally without an RPC or fake success.
        assert_eq!(
            ctrl.ui().error.as_ref().unwrap().reason,
            AuthErrorReason::PasskeyUnsupported
        );
        assert!(
            !backend
                .calls()
                .iter()
                .any(|c| c.starts_with("begin_pk_reg"))
        );
        assert!(!ctrl.ui().passkey_registration.is_some());
    }

    #[test]
    fn totp_enrollment_disable_and_recovery_codes() {
        let (mut ctrl, backend, _sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        assert!(ctrl.dispatch(AuthAction::BeginTotpEnrollment));
        settle(&mut ctrl);
        assert!(ctrl.ui().totp_enrollment.is_some());
        ctrl.ui_mut().set_field(AuthField::Code, "654321");
        assert!(ctrl.dispatch(AuthAction::ConfirmTotpEnrollment {
            ceremony_id: String::new(),
            code: String::new()
        }));
        settle(&mut ctrl);
        assert_eq!(ctrl.ui().recovery_codes.len(), 10);
        assert_eq!(ctrl.ui().recovery_source, RecoveryCodeSource::Enroll);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| c == "confirm_totp:totp-1:654321")
        );
        assert!(ctrl.dispatch(AuthAction::RegenerateRecoveryCodes {
            method: MfaMethod::Totp,
            code: "111222".into()
        }));
        settle(&mut ctrl);
        assert_eq!(ctrl.ui().recovery_source, RecoveryCodeSource::Regenerate);
        assert!(ctrl.dispatch(AuthAction::DisableTotp {
            method: MfaMethod::Totp,
            code: "333444".into()
        }));
        settle(&mut ctrl);
        assert!(ctrl.ui().recovery_codes.is_empty());
    }

    #[test]
    fn step_up_password_totp_and_passkey() {
        let (mut ctrl, backend, _sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        ctrl.dispatch(AuthAction::SetStepUpChoice(StepUpChoice::Password));
        ctrl.ui_mut()
            .set_field(AuthField::StepUpCode, "correct horse battery");
        assert!(ctrl.dispatch(AuthAction::SubmitStepUp));
        settle(&mut ctrl);
        assert!(backend.calls().iter().any(|c| c == "step_up:Password"));
        assert!(ctrl.ui().step_up_code.text.is_empty());

        ctrl.dispatch(AuthAction::SetStepUpChoice(StepUpChoice::Totp));
        ctrl.ui_mut().set_field(AuthField::StepUpCode, "123456");
        assert!(ctrl.dispatch(AuthAction::SubmitStepUp));
        settle(&mut ctrl);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| c == "step_up:Authenticator app")
        );

        ctrl.dispatch(AuthAction::SetStepUpChoice(StepUpChoice::Passkey));
        assert!(ctrl.dispatch(AuthAction::SubmitStepUp));
        settle(&mut ctrl);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| c == "begin_pk_assert:StepUp")
        );
        settle(&mut ctrl);
        // Mock finish returns a session grant; step-up assertion falls back to
        // applying the returned outcome without pretending a ceremony success.
        assert_eq!(ctrl.state().status, AuthStatus::Authenticated);
    }

    #[test]
    fn security_sessions_revoke_refresh_and_logout_all() {
        let (mut ctrl, backend, sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        assert!(ctrl.dispatch(AuthAction::RevokeSession("sess-2".into())));
        settle(&mut ctrl);
        assert!(backend.calls().iter().any(|c| c == "revoke:sess-2"));
        assert!(ctrl.dispatch(AuthAction::RefreshSession));
        settle(&mut ctrl);
        assert_eq!(sessions.token().as_deref(), Some("ct1_refreshed"));
        assert!(ctrl.dispatch(AuthAction::LogoutAll));
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert!(sessions.token().is_none());
        assert!(ctrl.state().sessions.is_empty());
    }

    #[test]
    fn restore_session_resumes_and_maps_expired_token() {
        let backend = MockBackend::new();
        let store = chat_platform::MemorySecretStore::new();
        store
            .set(chat_core::session::SESSION_SECRET_KEY, "corrupt")
            .unwrap();
        let sessions = Arc::new(SessionManager::new(Box::new(store)));
        let mut ctrl = AuthController::new(
            backend.clone(),
            sessions.clone(),
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        assert!(!ctrl.restore_session(now_ms()));
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);

        // Persist a real grant then restore with a new controller.
        let proto_grant: chat_core::proto::SessionGrant = (&grant()).into();
        sessions.accept_grant(&proto_grant).unwrap();
        let mut ctrl2 = AuthController::new(
            backend,
            sessions,
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        assert!(ctrl2.restore_session(now_ms()));
        assert_eq!(ctrl2.state().status, AuthStatus::Restoring);
        settle(&mut ctrl2);
        assert_eq!(ctrl2.state().status, AuthStatus::Authenticated);
        assert_eq!(ctrl2.state().user().unwrap().handle, "ada");
    }

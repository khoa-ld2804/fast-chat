    struct HangingStore {
        release: Arc<(Mutex<bool>, std::sync::Condvar)>,
    }

    impl SecretStore for HangingStore {
        fn get(&self, _key: &str) -> Result<Option<String>, chat_platform::PlatformError> {
            let (lock, cvar) = &*self.release;
            let mut released = lock.lock().unwrap();
            while !*released {
                released = cvar.wait(released).unwrap();
            }
            Ok(None)
        }
        fn set(&self, _key: &str, _value: &str) -> Result<(), chat_platform::PlatformError> {
            Ok(())
        }
        fn delete(&self, _key: &str) -> Result<(), chat_platform::PlatformError> {
            Ok(())
        }
    }

    #[test]
    fn restore_session_async_resumes_without_blocking_dispatch() {
        let (mut ctrl, _backend, sessions) = controller();
        let proto_grant: chat_core::proto::SessionGrant = (&grant()).into();
        sessions.accept_grant(&proto_grant).unwrap();
        let mut ctrl2 = AuthController::new(
            MockBackend::new(),
            sessions,
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        let started = std::time::Instant::now();
        assert!(ctrl2.dispatch(AuthAction::Start));
        assert!(started.elapsed() < Duration::from_millis(100));
        assert_eq!(ctrl2.state().status, AuthStatus::Restoring);
        settle(&mut ctrl2);
        assert_eq!(ctrl2.state().status, AuthStatus::Authenticated);
        let _ = &mut ctrl;
    }

    #[test]
    fn restore_session_async_hanging_keyring_fails_to_sign_in_with_error() {
        let release = Arc::new((Mutex::new(false), std::sync::Condvar::new()));
        let sessions = Arc::new(SessionManager::new(Box::new(HangingStore {
            release: release.clone(),
        })));
        let mut ctrl = AuthController::new(
            MockBackend::new(),
            sessions,
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        let started = std::time::Instant::now();
        assert!(ctrl.dispatch(AuthAction::Start));
        // Dispatch returned immediately; UI thread was never blocked on keyring.
        assert!(started.elapsed() < Duration::from_millis(100));
        assert_eq!(ctrl.state().status, AuthStatus::Restoring);
        let deadline = std::time::Instant::now() + RESTORE_TIMEOUT + Duration::from_millis(700);
        loop {
            ctrl.poll();
            if !ctrl.ui().pending && ctrl.ui().screen == AuthScreen::Login {
                break;
            }
            assert!(std::time::Instant::now() < deadline, "restore must time out");
            std::thread::sleep(Duration::from_millis(5));
        }
        let error = ctrl.ui().error.as_ref().expect("visible restore error");
        assert_eq!(error.reason, AuthErrorReason::Unavailable);
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert!(ctrl.state().user().is_none());
        {
            let (lock, cvar) = &*release;
            *lock.lock().unwrap() = true;
            cvar.notify_all();
        }
    }

    #[test]
    fn restore_transport_failure_keeps_saved_session() {
        let backend = MockBackend::new();
        let sessions = Arc::new(SessionManager::new(Box::new(
            chat_platform::MemorySecretStore::new(),
        )));
        let proto_grant: chat_core::proto::SessionGrant = (&grant()).into();
        sessions.accept_grant(&proto_grant).unwrap();
        backend.state.lock().unwrap().fail = Some(AuthError::new(AuthErrorReason::Unavailable));
        let mut ctrl = AuthController::new(
            backend,
            sessions.clone(),
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        assert!(ctrl.restore_session(now_ms()));
        assert_eq!(ctrl.state().status, AuthStatus::Restoring);
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert_eq!(ctrl.ui().screen, AuthScreen::Login);
        assert!(
            ctrl.ui()
                .notice
                .as_ref()
                .unwrap()
                .contains("saved session was kept")
        );
        assert!(ctrl.ui().error.as_ref().is_some());
        assert_eq!(sessions.token().as_deref(), Some("ct1_test_token"));
    }

    #[test]
    fn restore_invalid_token_clears_saved_session() {
        let backend = MockBackend::new();
        let sessions = Arc::new(SessionManager::new(Box::new(
            chat_platform::MemorySecretStore::new(),
        )));
        let proto_grant: chat_core::proto::SessionGrant = (&grant()).into();
        sessions.accept_grant(&proto_grant).unwrap();
        backend.state.lock().unwrap().fail = Some(AuthError::new(AuthErrorReason::InvalidToken));
        let mut ctrl = AuthController::new(
            backend,
            sessions.clone(),
            Box::new(MemoryBrowserAuth::default()),
            "http://127.0.0.1:58080",
        );
        assert!(ctrl.restore_session(now_ms()));
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert!(sessions.token().is_none());
        assert!(
            ctrl.ui()
                .notice
                .as_ref()
                .unwrap()
                .contains("Couldn’t restore")
        );
    }

    #[test]
    fn session_error_maps_and_signs_out() {
        let (mut ctrl, backend, sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        backend.state.lock().unwrap().fail = Some(AuthError::new(AuthErrorReason::SessionRevoked));
        assert!(ctrl.dispatch(AuthAction::RefreshSession));
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert!(sessions.token().is_none());
        assert_eq!(
            ctrl.ui().error.as_ref().unwrap().reason,
            AuthErrorReason::SessionRevoked
        );
    }

    #[test]
    fn pending_guard_and_single_flight_refresh() {
        let (mut ctrl, backend, sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        assert!(ctrl.dispatch(AuthAction::RefreshSession));
        // While pending, a second refresh is rejected (no Latest overwrite).
        assert!(!ctrl.dispatch(AuthAction::RefreshSession));
        assert!(!ctrl.dispatch(AuthAction::Logout));
        settle(&mut ctrl);
        assert_eq!(sessions.token().as_deref(), Some("ct1_refreshed"));
        assert_eq!(
            backend.calls().iter().filter(|c| *c == "refresh").count(),
            1
        );

        // Stale refresh replies are ignored (generation guard).
        ctrl.sessions.accept_grant(&(&grant()).into()).unwrap();
        let stale = Reply {
            kind: ReplyKind::RefreshSession,
            refresh_generation: Some(ctrl.refresh_generation),
            result: Ok(ReplyData::Refresh {
                token: "ct1_stale".into(),
                expires_at_ms: now_ms() + 1_000,
            }),
        };
        ctrl.refresh_generation += 1;
        ctrl.apply_reply(stale);
        assert_eq!(ctrl.sessions.token().as_deref(), Some("ct1_test_token"));
    }

    #[test]
    fn auto_refresh_on_expiry_and_after_session_expired() {
        let (mut ctrl, backend, sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        // Near expiry triggers auto refresh on poll.
        let now = now_ms();
        ctrl.state.snapshot.expires_at_ms = Some(now + 10_000);
        assert!(ctrl.poll_at(now));
        settle(&mut ctrl);
        assert_eq!(sessions.token().as_deref(), Some("ct1_refreshed"));
        assert!(ctrl.state.snapshot.expires_at_ms.unwrap() > now + 10_000);

        // session_expired on a normal RPC refreshes once instead of logging out.
        backend.state.lock().unwrap().fail_once =
            Some(AuthError::new(AuthErrorReason::SessionExpired));
        assert!(ctrl.dispatch(AuthAction::RevokeSession("sess-2".into())));
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::Authenticated);
        assert_eq!(ctrl.ui().error, None);
        assert_eq!(sessions.token().as_deref(), Some("ct1_refreshed"));
    }

    #[test]
    fn logout_failure_clears_locally_and_retries_server_revocation() {
        let (mut ctrl, backend, sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        backend.state.lock().unwrap().fail_once =
            Some(AuthError::new(AuthErrorReason::Unavailable));
        assert!(ctrl.dispatch(AuthAction::Logout));
        settle(&mut ctrl);
        // Local state cleared immediately; best-effort retry revokes server-side.
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
        assert!(sessions.token().is_none());
        assert_eq!(backend.calls().iter().filter(|c| *c == "logout").count(), 2);
    }

    #[test]
    fn security_load_error_preserves_existing_overview() {
        let (mut ctrl, backend, _sessions) = controller();
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        assert!(ctrl.state().mfa.as_ref().is_some_and(|m| m.totp_enabled));
        backend.state.lock().unwrap().fail_once =
            Some(AuthError::new(AuthErrorReason::Unavailable));
        assert!(ctrl.dispatch(AuthAction::RefreshSecurity));
        settle(&mut ctrl);
        assert!(ctrl.state().mfa.as_ref().is_some_and(|m| m.totp_enabled));
        assert_eq!(
            ctrl.ui().error.as_ref().unwrap().reason,
            AuthErrorReason::Unavailable
        );
    }

    #[test]
    fn oidc_callback_requires_pending_flow_state_and_strict_shape() {
        let (mut ctrl, backend, _sessions) = controller();
        // Bare/custom scheme and unsolicited callbacks are rejected.
        assert!(!ctrl.dispatch(AuthAction::OidcCallback("?code=cta_once".into())));
        assert!(!ctrl.dispatch(AuthAction::OidcCallback(
            "fastchat://auth/callback?code=cta_once".into()
        )));
        assert!(!ctrl.dispatch(AuthAction::OidcCallback(
            "http://127.0.0.1:4567/callback?state=s1&code=cta_once".into()
        )));
        assert_eq!(
            ctrl.ui().error.as_ref().unwrap().reason,
            AuthErrorReason::InvalidGrant
        );

        // Start a real login flow so the loopback listener binds a state nonce.
        assert!(ctrl.dispatch(AuthAction::BeginOidcLogin("dev".into())));
        let (loopback_state, port) = ctrl
            .oidc_flow
            .as_ref()
            .map(|f| {
                let redirect = f.listener.redirect_uri.clone();
                let state = redirect.split("state=").nth(1).unwrap().to_owned();
                let port = redirect
                    .trim_start_matches("http://127.0.0.1:")
                    .split(['/', '?'])
                    .next()
                    .unwrap()
                    .to_owned();
                (state, port)
            })
            .unwrap();
        // Wrong state rejected.
        assert!(!ctrl.dispatch(AuthAction::OidcCallback(format!(
            "http://127.0.0.1:{port}/callback?state=wrong&code=cta_once"
        ))));
        assert!(!backend.calls().iter().any(|c| c.starts_with("exchange:")));

        // Correct state/method/query accepted and exchanged.
        assert!(ctrl.dispatch(AuthAction::OidcCallback(format!(
            "http://127.0.0.1:{port}/callback?state={loopback_state}&code=cta_once"
        ))));
        settle(&mut ctrl);
        assert_eq!(ctrl.state().status, AuthStatus::Authenticated);
        assert!(
            backend
                .calls()
                .iter()
                .any(|c| c.starts_with("exchange:cta_once:"))
        );
    }

    #[test]
    fn oidc_error_and_link_callbacks_are_strict() {
        let (mut ctrl, backend, _sessions) = controller();
        assert!(ctrl.dispatch(AuthAction::BeginOidcLogin("dev".into())));
        let (state, port) = ctrl
            .oidc_flow
            .as_ref()
            .map(|f| {
                let redirect = f.listener.redirect_uri.clone();
                let state = redirect.split("state=").nth(1).unwrap().to_owned();
                let port = redirect
                    .trim_start_matches("http://127.0.0.1:")
                    .split(['/', '?'])
                    .next()
                    .unwrap()
                    .to_owned();
                (state, port)
            })
            .unwrap();
        assert!(!ctrl.dispatch(AuthAction::OidcCallback(format!(
            "http://127.0.0.1:{port}/callback?state={state}&error=<script>"
        ))));
        assert_eq!(
            ctrl.ui().error.as_ref().unwrap().reason,
            AuthErrorReason::InvalidGrant
        );

        // Link flow requires a pending link and linked=ok only.
        ctrl.ui_mut().set_field(AuthField::Email, "ada@example.com");
        ctrl.ui_mut()
            .set_field(AuthField::Password, "correct horse battery");
        ctrl.dispatch(AuthAction::SubmitLogin);
        settle(&mut ctrl);
        let calls_before = backend.calls().len();
        assert!(ctrl.dispatch(AuthAction::BeginOidcLink("dev".into())));
        settle(&mut ctrl);
        let (link_state, link_port) = ctrl
            .oidc_flow
            .as_ref()
            .map(|f| {
                let redirect = f.listener.redirect_uri.clone();
                let state = redirect.split("state=").nth(1).unwrap().to_owned();
                let port = redirect
                    .trim_start_matches("http://127.0.0.1:")
                    .split(['/', '?'])
                    .next()
                    .unwrap()
                    .to_owned();
                (state, port)
            })
            .unwrap();
        assert!(ctrl.dispatch(AuthAction::OidcCallback(format!(
            "http://127.0.0.1:{link_port}/callback?state={link_state}&linked=ok"
        ))));
        settle(&mut ctrl);
        assert!(ctrl.ui().notice.as_ref().unwrap().contains("connected"));
        assert!(
            backend.calls()[calls_before..]
                .iter()
                .any(|c| c == "list_identities"),
            "linked callback reloads security overview"
        );
    }

    #[test]
    fn signed_out_security_actions_rejected() {
        let (mut ctrl, backend, _sessions) = controller();
        assert!(!ctrl.dispatch(AuthAction::Open(AuthScreen::Security)));
        assert!(!ctrl.dispatch(AuthAction::BeginTotpEnrollment));
        assert!(!ctrl.dispatch(AuthAction::SubmitChangePassword));
        assert!(!ctrl.dispatch(AuthAction::LogoutAll));
        assert!(backend.calls().is_empty());
        assert_eq!(ctrl.state().status, AuthStatus::SignedOut);
    }

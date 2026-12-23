    use super::*;
    use chat_core::proto;
    use prost::Message;

    #[test]
    fn proto_roundtrip_for_grant_and_timestamps() {
        let grant = SessionGrant {
            token: "ct1_secret".into(),
            session_id: "s1".into(),
            expires_at_ms: 1_700_000_000_250,
            user: AuthUser {
                id: "u1".into(),
                email: "ada@example.com".into(),
                handle: "ada".into(),
                display_name: "Ada Lovelace".into(),
                email_verified: true,
                mfa_enabled: true,
                created_at_ms: 1_600_000_000_000,
            },
            auth_method: AuthMethod::Passkey,
            mfa_verified: true,
            email_verified: true,
            step_up_expires_at_ms: 1_700_000_300_000,
        };
        let proto: proto::SessionGrant = (&grant).into();
        assert_eq!(proto.expires_at.as_ref().unwrap().nanos, 250_000_000);
        let back = SessionGrant::from(proto);
        assert_eq!(back, grant);
        assert_eq!(timestamp_ms(None), 0);
        assert!(proto_ts(0).is_none());

        let status = proto::MfaStatus {
            totp_enabled: true,
            recovery_codes_remaining: 9,
            step_up_expires_at: proto_ts(123_000),
        };
        let domain = MfaStatus::from(status);
        assert_eq!(domain.recovery_codes_remaining, 9);
        assert_eq!(domain.step_up_expires_at_ms, 123_000);

        let session = SessionInfo::from(proto::SessionInfo {
            id: "s1".into(),
            auth_method: proto::AuthMethod::Oidc as i32,
            created_at: proto_ts(1_000),
            expires_at: proto_ts(2_000),
            current: true,
            ..Default::default()
        });
        assert_eq!(session.auth_method, AuthMethod::Oidc);
        assert!(session.current);
    }

    #[test]
    fn enum_wire_mapping_and_unknown_fallback() {
        for (value, expected) in [
            (0, AuthMethod::Unspecified),
            (1, AuthMethod::Password),
            (2, AuthMethod::Passkey),
            (3, AuthMethod::Oidc),
            (99, AuthMethod::Unspecified),
        ] {
            assert_eq!(AuthMethod::from_proto(value), expected);
            assert_eq!(expected.as_proto(), if value == 99 { 0 } else { value });
        }
        for (value, expected) in [
            (1, MfaMethod::Totp),
            (2, MfaMethod::RecoveryCode),
            (9, MfaMethod::Unspecified),
        ] {
            assert_eq!(MfaMethod::from_proto(value), expected);
        }
        assert_eq!(PasskeyPurpose::Login.as_proto(), 1);
        assert_eq!(PasskeyPurpose::StepUp.as_proto(), 2);
        assert_eq!(AuthMethod::Oidc.label(), "Single sign-on");
        assert_eq!(MfaMethod::RecoveryCode.label(), "Recovery code");
    }

    #[test]
    fn auth_result_outcomes_and_challenge() {
        let grant = SessionGrant::default();
        let proto_grant: proto::SessionGrant = (&grant).into();
        let outcome = AuthOutcome::from_proto(
            proto::AuthResult {
                outcome: Some(proto::auth_result::Outcome::Session(proto_grant)),
            },
            "",
        )
        .unwrap();
        assert!(matches!(outcome, AuthOutcome::Session(_)));

        let mfa = proto::MfaChallenge {
            challenge_token: "chal".into(),
            expires_at: proto_ts(5_000),
            methods: vec![
                proto::MfaMethod::Totp as i32,
                proto::MfaMethod::RecoveryCode as i32,
            ],
        };
        let outcome = AuthOutcome::from_proto(
            proto::AuthResult {
                outcome: Some(proto::auth_result::Outcome::Mfa(mfa)),
            },
            "ada@example.com",
        )
        .unwrap();
        match outcome {
            AuthOutcome::Mfa(challenge) => {
                assert_eq!(challenge.email, "ada@example.com");
                assert_eq!(
                    challenge.methods,
                    vec![MfaMethod::Totp, MfaMethod::RecoveryCode]
                );
                assert_eq!(challenge.expires_at_ms, 5_000);
            }
            _ => panic!("expected mfa"),
        }
        let empty = proto::AuthResult { outcome: None };
        assert_eq!(
            AuthOutcome::from_proto(empty, "").unwrap_err().reason,
            crate::error::AuthErrorReason::InvalidRequest
        );
    }

    #[test]
    fn snapshot_helpers_initialis_and_guards() {
        let mut user = AuthUser {
            display_name: "Ada Lovelace".into(),
            handle: "ada".into(),
            ..Default::default()
        };
        assert_eq!(user.initials(), "AL");
        user.display_name = "  ".into();
        assert_eq!(user.initials(), "A");
        user.handle.clear();
        assert_eq!(user.initials(), "#");

        let snapshot = AuthSnapshot::default();
        assert!(!snapshot.is_authenticated());
        assert_eq!(step_up_remaining_ms(Some(1_000), 500), Some(500));
        assert_eq!(step_up_remaining_ms(Some(500), 500), None);
        assert_eq!(step_up_remaining_ms(None, 500), None);
        assert_eq!(login_failure_delay_ms(4), 0);
        assert_eq!(login_failure_delay_ms(5), 1000);
        assert_eq!(login_failure_delay_ms(9), 16_000);
        assert_eq!(login_failure_delay_ms(20), 30_000);
        assert!(failure_window_active(
            1_000,
            1_000 + crate::constants::LOGIN_FAILURE_WINDOW_MS - 1
        ));
        assert!(!failure_window_active(
            1_000,
            1_000 + crate::constants::LOGIN_FAILURE_WINDOW_MS
        ));
    }

    #[test]
    fn error_info_proto_message_is_usable_in_memory() {
        let info = proto::ErrorInfo {
            reason: "invalid_code".into(),
            field: "code".into(),
            ..Default::default()
        };
        assert!(!info.encode_to_vec().is_empty());
    }

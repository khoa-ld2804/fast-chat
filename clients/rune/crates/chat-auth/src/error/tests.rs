    use super::*;
    use crate::error::auth::parse_retry_after;
    use chat_core::CoreError;
    use prost::Message;
    use tonic::{Code, Status};

    fn status_with_info(code: Code, message: &str, detail: chat_proto::v1::ErrorInfo) -> Status {
        // `chat-core` accepts a bare `chat.v1.ErrorInfo` blob as status details.
        Status::with_details(code, message, detail.encode_to_vec().into())
    }

    #[test]
    fn maps_reason_field_and_step_up_detail() {
        let status = status_with_info(
            Code::FailedPrecondition,
            "step-up verification required",
            chat_proto::v1::ErrorInfo {
                reason: "step_up_required".into(),
                step_up_max_age_s: 300,
                action: "reauth".into(),
                retryable: false,
                ..Default::default()
            },
        );
        let err = map_status(status);
        assert_eq!(err.reason, AuthErrorReason::StepUpRequired);
        assert_eq!(err.step_up_max_age_s, Some(300));
        assert_eq!(err.action.as_deref(), Some("reauth"));
        assert!(err.reason.needs_step_up());
    }

    #[test]
    fn preserves_retryable_revision_and_maps_aborted_and_retry_parse() {
        let status = status_with_info(
            Code::Aborted,
            "request abc123 retry after 2s",
            chat_proto::v1::ErrorInfo {
                reason: "aborted".into(),
                retryable: true,
                current_revision: 42,
                ..Default::default()
            },
        );
        let err = map_status(status);
        assert_eq!(err.reason, AuthErrorReason::Conflict);
        assert!(err.retryable);
        assert_eq!(err.current_revision, Some(42));
        let aborted = map_code(Code::Aborted);
        assert_eq!(aborted, AuthErrorReason::Conflict);

        // Message fallback ignores request-id digits before the real wait.
        let status = Status::resource_exhausted("request abc123 retry after 2s");
        let err = map_status(status);
        assert_eq!(err.reason, AuthErrorReason::RateLimited);
        assert_eq!(err.retry_after_ms, Some(2_000));
        assert_eq!(parse_retry_after("retry in 15s"), Some(15_000));
        assert_eq!(parse_retry_after("no wait here"), None);

        assert!(AuthErrorReason::InvalidToken.ends_session());
        assert!(AuthErrorReason::SessionRevoked.ends_session());
        assert!(!AuthErrorReason::Unavailable.ends_session());
        assert!(AuthErrorReason::Unavailable.is_transient());
    }

    #[test]
    fn maps_rate_limit_retry_after_and_copy() {
        let status = status_with_info(
            Code::ResourceExhausted,
            "slow down",
            chat_proto::v1::ErrorInfo {
                reason: "rate_limited".into(),
                retry_after_ms: 30_000,
                retryable: true,
                ..Default::default()
            },
        );
        let err = map_status(status);
        assert_eq!(err.reason, AuthErrorReason::RateLimited);
        assert_eq!(err.retry_after_ms, Some(30_000));
        let (_, detail) = err.copy();
        assert!(detail.contains("30 s"), "{detail}");
        assert_eq!(format_wait(61_000), "2 min");
        assert_eq!(format_wait(999), "1 s");
    }

    #[test]
    fn falls_back_to_code_and_never_exposes_codes() {
        let err = AuthError::from_core(&CoreError::from_status(Status::unauthenticated("raw")));
        assert_eq!(err.reason, AuthErrorReason::Unauthenticated);
        assert!(err.reason.ends_session());
        assert_eq!(
            map_code(Code::ResourceExhausted),
            AuthErrorReason::RateLimited
        );
        assert_eq!(map_code(Code::Unavailable), AuthErrorReason::Unavailable);
        let (title, detail) = AuthError::new(AuthErrorReason::InvalidCredentials).copy();
        assert!(title.contains("doesn’t match"));
        assert!(!detail.contains("invalid_credentials"));
    }

    #[test]
    fn server_reasons_round_trip() {
        for reason in [
            "invalid_email",
            "invalid_password",
            "invalid_handle",
            "invalid_display_name",
            "invalid_name",
            "invalid_code",
            "invalid_token",
            "invalid_grant",
            "invalid_credentials",
            "invalid_ceremony",
            "email_not_verified",
            "email_taken",
            "handle_taken",
            "step_up_required",
            "rate_limited",
            "overloaded",
            "mfa_challenge_expired",
            "ceremony_expired",
            "passkey_exists",
            "passkey_limit_reached",
            "no_passkey",
            "passkey_not_found",
            "passkey_counter_invalid",
            "last_auth_method",
            "identity_linked_elsewhere",
            "identity_not_linked",
            "oidc_link_required",
            "oidc_provider_unavailable",
            "session_expired",
            "session_revoked",
            "invalid_proof",
            "mystery_new_reason",
        ] {
            let mapped = AuthErrorReason::from_reason(reason);
            assert!(!mapped.title().is_empty(), "{reason}");
            if reason == "mystery_new_reason" || reason == "invalid_proof" {
                assert_eq!(mapped, AuthErrorReason::Unknown, "{reason}");
            } else {
                assert_ne!(mapped, AuthErrorReason::Unknown, "{reason}");
            }
            let json = serde_json::to_string(&mapped).unwrap();
            assert!(json.starts_with('"'));
        }
        assert_eq!(
            AuthErrorReason::from_reason("invalid_password").as_str(),
            "invalid_password"
        );
    }

use super::*;

// ------------------------------ ErrorInfo / date / errors ------------------------------

#[test]
fn project_error_preserves_error_info_hints() {
    let core = CoreError::Rpc {
        code: Code::FailedPrecondition,
        message: "version conflict".into(),
        detail: Some(ErrorInfo {
            reason: "version_conflict".into(),
            field: "base_version".into(),
            retryable: true,
            retry_after_ms: 250,
            limit: 42,
            current_revision: 9,
            step_up_max_age_s: 300,
            provider_id: "prov-1".into(),
            action: "reload".into(),
        }),
    };
    let err = ProjectError::from_core(&core);
    assert_eq!(err.reason, "version_conflict");
    assert!(err.is_version_conflict());
    assert_eq!(err.field.as_deref(), Some("base_version"));
    assert_eq!(err.limit, Some(42));
    assert_eq!(err.current_revision, Some(9));
    assert_eq!(err.retry_after_ms, Some(250));
    assert_eq!(err.action.as_deref(), Some("reload"));
    assert_eq!(err.provider_id.as_deref(), Some("prov-1"));
    assert_eq!(err.step_up_max_age_s, Some(300));
    assert!(
        !err.is_retryable(),
        "version conflict is not auto-retryable"
    );
}

#[test]
fn injected_today_offset_is_consistent_in_state() {
    let state = ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Member)
        .with_now_ms(1_797_883_200_000, 9 * 60);
    assert_eq!(state.today_iso(), "2026-12-22");
    let state = ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Member)
        .with_now_ms(1_797_883_200_000, 0);
    assert_eq!(state.today_iso(), "2026-12-21");
}

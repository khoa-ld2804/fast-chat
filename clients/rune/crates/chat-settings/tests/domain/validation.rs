//! Font grid, JSON cap, wire errors and idempotency validation tests.

use super::*;

#[test]
fn f32_font_grid_accepts_every_deci_step_and_rejects_off_grid() {
    let mut prefs = AppearancePreferences::default();
    let mut step = 100; // 10.0 px
    while step <= 360 {
        prefs.font_size_message = step as f32 / 10.0;
        prefs
            .validate_wire()
            .unwrap_or_else(|e| panic!("message {step}: {e}"));
        step += 1;
    }
    let mut step = 90; // 9.0 px
    while step <= 240 {
        prefs.font_size_ui = step as f32 / 10.0;
        prefs
            .validate_wire()
            .unwrap_or_else(|e| panic!("ui {step}: {e}"));
        step += 1;
    }
    prefs.font_size_message = 13.55;
    let err = prefs.validate_wire().unwrap_err();
    assert_eq!(err.field(), Some("font_size_message"));
    assert_eq!(err.reason(), "invalid_preferences");
    assert!(!err.retryable());
    prefs.font_size_message = 13.5;
    prefs.font_size_ui = 9.04;
    assert_eq!(
        prefs.validate_wire().unwrap_err().field(),
        Some("font_size_ui")
    );
}

#[test]
fn canonical_json_cap_is_shared_and_inclusive() {
    let prefs = AppearancePreferences::default();
    let json = prefs.canonical_wire_json();
    assert_eq!(json, serde_json::to_string(&prefs).unwrap());
    assert!(json.starts_with("{\"palette\":\"notebook\",\"themeMode\":\"light\","));
    assert!(json.len() <= 4096);
    validate_appearance_json_size(&json).unwrap();
    validate_appearance_json_size(&"a".repeat(4096)).unwrap();
    let err = validate_appearance_json_size(&"a".repeat(4097)).unwrap_err();
    assert_eq!(err.field(), Some("appearance"));
    assert_eq!(err.limit(), Some(4096));
    assert_eq!(err.reason(), "invalid_preferences");
}

#[test]
fn wire_error_preserves_error_info_and_retry_hints() {
    let info = ErrorInfo {
        reason: "unavailable".into(),
        field: "appearance".into(),
        retryable: true,
        retry_after_ms: 250,
        limit: 12,
        current_revision: 9,
        ..Default::default()
    };
    let err = SettingsError::from_preferences_core(CoreError::Rpc {
        code: tonic::Code::Unavailable,
        message: "down".into(),
        detail: Some(info),
    });
    assert_eq!(err.reason(), "unavailable");
    assert_eq!(err.field(), Some("appearance"));
    assert_eq!(err.limit(), Some(12));
    assert!(err.retryable());
    assert_eq!(err.retry_after_ms(), 250);
    assert_eq!(err.current_revision(), Some(9));
    assert_eq!(err.error_info().unwrap().retryable, true);

    let invalid = SettingsError::from_preferences_core(CoreError::Rpc {
        code: tonic::Code::InvalidArgument,
        message: "bad".into(),
        detail: Some(ErrorInfo {
            reason: "invalid_preferences".into(),
            field: "font_size_ui".into(),
            retryable: false,
            ..Default::default()
        }),
    });
    assert!(!invalid.retryable());
    assert_eq!(invalid.field(), Some("font_size_ui"));

    // Transport errors retry; missing RPC client is not retryable.
    let transport = SettingsError::from(CoreError::Transport("timeout".into()));
    assert!(transport.retryable());
    assert!(!SettingsError::Core("no RPC client configured".into()).retryable());
}

#[test]
fn strict_proto_echo_rejects_unknown_values() {
    let mut proto = AppearancePreferences::default().to_proto().unwrap();
    AppearancePreferences::try_from_proto(&proto).unwrap();
    proto.palette = "bogus".into();
    let err = AppearancePreferences::try_from_proto(&proto).unwrap_err();
    assert_eq!(err.field(), Some("palette"));
    proto = AppearancePreferences::default().to_proto().unwrap();
    proto.font_size_message = 13.55;
    let err = AppearancePreferences::try_from_proto(&proto).unwrap_err();
    assert_eq!(err.field(), Some("font_size_message"));
}

#[test]
fn push_tokens_are_masked_in_display_and_debug() {
    let reg =
        PushRegistration::new(PushPlatformId::Android, "secret-token-1234", "device-9876").unwrap();
    assert_eq!(reg.masked_token(), "••••1234");
    assert_eq!(reg.masked_device_id(), "••••9876");
    assert_eq!(mask_secret(""), "—");
    assert_eq!(mask_secret("ab"), "••••ab");
    let dbg = format!("{reg:?}");
    assert!(!dbg.contains("secret-token"), "{dbg}");
    assert!(dbg.contains("1234"));
    let mut state = SettingsState::default();
    state.push.register(reg).unwrap();
    let dbg = format!("{state:?}");
    assert!(!dbg.contains("secret-token"), "{dbg}");
    let payload = PushPayload::parse(r#"{"title":"Secret","body":"Message body"}"#).unwrap();
    let dbg = format!("{payload:?}");
    assert!(!dbg.contains("Secret") && !dbg.contains("Message body"));
}

#[test]
fn preferences_idempotency_key_reuse_and_invalidation() {
    let mut controller = SettingsController::in_memory();
    let (_, v1, id1) = controller.prepare_preferences_update().unwrap();
    assert_eq!(v1, 0);
    let (_, _, id2) = controller.prepare_preferences_update().unwrap();
    assert_eq!(id1, id2, "unchanged payload/version retries same key");
    controller
        .dispatch(Action::SetFontSizeMessage(14.0))
        .unwrap();
    let (_, _, id3) = controller.prepare_preferences_update().unwrap();
    assert_ne!(id1, id3, "new payload/version must use a new key");
    // Rebasing to a new server version clears the stale key.
    let prefs = controller.state().appearance.clone();
    controller
        .dispatch(Action::ApplyRemotePreferences {
            appearance: prefs,
            version: 4,
        })
        .unwrap();
    let (_, v4, id4) = controller.prepare_preferences_update().unwrap();
    assert_eq!(v4, 4);
    assert_ne!(id1, id4);
}

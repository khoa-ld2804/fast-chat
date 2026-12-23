//! Preference wire validation and RPC mapping tests.

use super::*;

#[test]
fn preference_wire_validation_matches_docs_10() {
    let prefs = AppearancePreferences::default();
    prefs.validate_wire().unwrap();
    let proto = prefs.to_proto().unwrap();
    assert_eq!(proto.palette, "notebook");
    assert_eq!(proto.theme_mode, "light");
    assert_eq!(proto.radius, "soft");
    assert_eq!(proto.text_density, 100);
    assert_eq!(proto.message_layout, "bubbles");
    assert_eq!(proto.bubble_style_mine, "solid");
    assert_eq!(proto.bubble_style_other, "solid");
    assert_eq!(proto.font_size_message, 13.5);
    assert_eq!(proto.font_size_ui, 13.5);
    assert_eq!(proto.language, "en");
    assert_eq!(proto.send_mode, "enter");
    assert!(!proto.reduce_motion);
    assert!(proto.show_timestamps);

    let check = |mutate: &dyn Fn(&mut AppearancePreferences), field: &str, limit: Option<u64>| {
        let mut bad = AppearancePreferences::default();
        mutate(&mut bad);
        let err = bad.validate_wire().unwrap_err();
        assert_eq!(err.reason(), "invalid_preferences");
        assert_eq!(err.field(), Some(field));
        assert_eq!(err.limit(), limit);
        let text = serde_json::json!(err.to_string());
        assert!(text.is_string());
    };
    check(
        &|p| p.font_size_message = 9.9,
        "font_size_message",
        Some(10),
    );
    check(
        &|p| p.font_size_message = 36.1,
        "font_size_message",
        Some(36),
    );
    check(&|p| p.font_size_message = 13.55, "font_size_message", None);
    check(&|p| p.font_size_ui = 8.9, "font_size_ui", Some(9));
    check(&|p| p.font_size_ui = 24.1, "font_size_ui", Some(24));
    check(&|p| p.text_density = 49, "text_density", Some(50));
    check(&|p| p.text_density = 201, "text_density", Some(200));
    check(
        &|p| p.message_layout = MessageLayoutId::Teams,
        "message_layout",
        None,
    );
    // Header/footer positions are still valid docs/10 inputs.
    let mut max = AppearancePreferences::default();
    max.font_size_message = 36.0;
    max.font_size_ui = 24.0;
    max.text_density = 200;
    max.to_proto().unwrap();
}

#[tokio::test]
async fn rpc_request_mapping_matches_proto() {
    let mut prefs = AppearancePreferences::default();
    prefs.palette = PaletteId::Linear;
    prefs.theme_mode = ThemeMode::Light;
    prefs.bubble_style_mine = BubbleStyleId::Outline;
    prefs.send_mode = SendModeId::Editor;
    let request = update_preferences_request(&prefs, 3, "req_123-abc").unwrap();
    assert_eq!(request.expected_version, 3);
    assert_eq!(request.client_request_id, "req_123-abc");
    let wire = request.appearance.unwrap();
    assert_eq!(wire.palette, "linear");
    assert_eq!(wire.theme_mode, "light");
    assert_eq!(wire.bubble_style_mine, "outline");
    assert_eq!(wire.send_mode, "editor");
    assert_eq!(validate_client_request_id("abc_DEF-123"), Ok(()));
    assert_eq!(
        validate_client_request_id(""),
        Err(SettingsError::InvalidIdempotencyKey)
    );
    assert_eq!(
        update_preferences_request(&prefs, 3, "bad key").unwrap_err(),
        SettingsError::InvalidIdempotencyKey
    );
    assert_eq!(
        update_preferences_request(&prefs, 3, &"a".repeat(65)).unwrap_err(),
        SettingsError::InvalidIdempotencyKey
    );
    let mut bad = AppearancePreferences::default();
    bad.font_size_message = 5.0;
    assert!(matches!(
        update_preferences_request(&bad, 0, "req-1"),
        Err(SettingsError::InvalidPreferences {
            field: "font_size_message",
            ..
        })
    ));

    // Push request mapping.
    let reg = PushRegistration::new(PushPlatformId::Android, "  tok  ", " dev-1 ").unwrap();
    let req = register_push_request(&reg).unwrap();
    assert_eq!(req.platform, 2);
    assert_eq!(req.token, "tok");
    assert_eq!(req.device_id, "dev-1");
    let unreg = unregister_push_request("  tok  ").unwrap();
    assert_eq!(unreg.token, "tok");
    assert_eq!(
        unregister_push_request("   ").unwrap_err(),
        SettingsError::InvalidPushToken
    );

    // Workspace mapping (empty fields keep current server values).
    let draft = WorkspaceGeneralDraft {
        name: " Design ".into(),
        initials: "DS".into(),
        tone: "success".into(),
        domain: "".into(),
        invite_code: "".into(),
    };
    let req = draft.to_request("ws_1");
    assert_eq!(req.workspace_id, "ws_1");
    assert_eq!(req.name, "Design");
    assert_eq!(req.initials, "DS");
    assert_eq!(req.tone, "success");
    assert_eq!(req.domain, "");
    assert_eq!(req.invite_code, "");
    assert_eq!(
        WorkspaceGeneralDraft {
            tone: "neon".into(),
            ..WorkspaceGeneralDraft::default()
        }
        .validate()
        .unwrap_err(),
        "Unsupported workspace tone: neon"
    );
    let ws = WorkspaceSettings::from(chat_core::proto::Workspace {
        id: "ws_1".into(),
        name: "Design".into(),
        initials: "DS".into(),
        tone: "".into(),
        domain: "design.example".into(),
        invite_code: "CODE".into(),
        role: "owner".into(),
        member_count: 12,
        owner_id: "u_1".into(),
        ..Default::default()
    });
    assert_eq!(ws.tone, "accent");
    assert_eq!(ws.role_label(), "Owner");
    assert!(ws.can_edit_general());

    // Version conflict mapping from CoreError details.
    let conflict = CoreError::Rpc {
        code: tonic::Code::FailedPrecondition,
        message: "stale".into(),
        detail: Some(ErrorInfo {
            reason: "preference_version_conflict".into(),
            field: "expected_version".into(),
            current_revision: 7,
            ..Default::default()
        }),
    };
    let mapped = SettingsError::from_preferences_core(conflict);
    assert_eq!(
        mapped,
        SettingsError::VersionConflict {
            current_version: 7,
            field: "expected_version".into()
        }
    );
    assert_eq!(mapped.reason(), "preference_version_conflict");

    // All RPC adapters type-check against a lazy shared channel.
    let rpc = ChatRpc::connect_lazy(&AppConfig::default()).unwrap();
    drop(get_me(&rpc));
    drop(get_preferences(&rpc));
    drop(list_sessions(&rpc));
    drop(list_workspaces(&rpc));
    drop(get_workspace(&rpc, "ws_1"));
    drop(register_push_token(&rpc, &reg));
    drop(unregister_push_token(&rpc, "tok"));
    drop(select_workspace(&rpc, "ws_1"));
    drop(rename_workspace(&rpc, "ws_1", "New"));
    drop(delete_workspace(&rpc, "ws_1"));
    drop(create_workspace(&rpc, "New", "N", "accent"));
    drop(update_preferences(&rpc, &prefs, 1, "req-1"));
    drop(update_workspace_general(&rpc, "ws_1", &draft));
}

//! Settings persistence and normalization tests.

use super::*;

fn temp_settings_path(tag: &str) -> std::path::PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!(
        "rune-settings-{tag}-{}-{nanos}.json",
        std::process::id()
    ))
}

#[test]
fn preferences_and_settings_persist_and_reload() {
    let path = temp_settings_path("roundtrip");
    let storage = FileSettingsStorage::new(&path);
    let mut controller = SettingsController::new(Box::new(storage.clone()));
    controller
        .dispatch(Action::SetDisplayName("  Mai Nguyen  ".into()))
        .unwrap();
    controller
        .dispatch(Action::SetHandle("@Mai.Nguyen!".into()))
        .unwrap();
    controller
        .dispatch(Action::SetBio("Hello bio  ".into()))
        .unwrap();
    controller
        .dispatch(Action::SetPresence(PresenceStatus::Dnd))
        .unwrap();
    controller.dispatch(Action::SaveProfile).unwrap();
    assert_eq!(controller.state().runtime.profile.handle, "mai.nguyen");
    assert_eq!(
        controller.state().runtime.profile.display_name,
        "Mai Nguyen"
    );

    controller
        .dispatch(Action::SetNotification(
            NotificationToggle::DirectMessages,
            false,
        ))
        .unwrap();
    controller
        .dispatch(Action::SetPrivacy(PrivacyToggle::ReadReceipts, false))
        .unwrap();
    controller
        .dispatch(Action::SetDmPolicy(DmPolicy::Members))
        .unwrap();
    controller
        .dispatch(Action::SetAdvanced(AdvancedToggle::DeveloperMode, true))
        .unwrap();

    controller
        .dispatch(Action::SetPalette(PaletteId::Notebook))
        .unwrap();
    controller
        .dispatch(Action::SetThemeMode(ThemeMode::System))
        .unwrap();
    controller
        .dispatch(Action::SetFontSizeMessage(15.0))
        .unwrap();
    controller.dispatch(Action::SetFontSizeUi(14.0)).unwrap();
    controller
        .dispatch(Action::SetLanguage(LanguageId::Vi))
        .unwrap();
    assert!(controller.state().preferences_dirty);
    controller.persist().unwrap();

    let reloaded = SettingsController::new(Box::new(storage.clone()));
    let state = reloaded.state();
    assert_eq!(state.runtime.profile.display_name, "Mai Nguyen");
    assert_eq!(state.runtime.profile.handle, "mai.nguyen");
    assert_eq!(state.runtime.profile.bio, "Hello bio");
    assert_eq!(state.runtime.profile.presence, PresenceStatus::Dnd);
    assert!(!state.runtime.notifications.direct_messages);
    assert!(state.runtime.notifications.mentions);
    assert!(!state.runtime.privacy.read_receipts);
    assert_eq!(state.runtime.privacy.dm_policy, DmPolicy::Members);
    assert!(state.runtime.advanced.developer_mode);
    assert_eq!(state.appearance.palette, PaletteId::Notebook);
    assert_eq!(state.appearance.theme_mode, ThemeMode::System);
    assert_eq!(state.appearance.font_size_message, 15.0);
    assert_eq!(state.appearance.font_size_ui, 14.0);
    assert_eq!(state.appearance.language, LanguageId::Vi);

    let _ = std::fs::remove_file(path);

    // Malformed JSON is quarantined with error status and defaults restored.
    let bad_dir = std::env::temp_dir().join(format!(
        "opencode-rune-settings-bad-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&bad_dir).unwrap();
    let bad = bad_dir.join("settings.json");
    std::fs::write(&bad, "{ definitely not json").unwrap();
    let broken = SettingsController::new(Box::new(FileSettingsStorage::new(&bad)));
    assert_eq!(broken.state().runtime, RuntimeSettings::default());
    assert_eq!(broken.state().appearance, AppearancePreferences::default());
    assert!(
        broken
            .state()
            .status
            .as_ref()
            .is_some_and(|s| s.text.contains("corrupt"))
    );
    let _ = std::fs::remove_dir_all(&bad_dir);
}

#[test]
fn settings_normalization_is_lossy_and_bounded() {
    let long_name: String = "n".repeat(100);
    let long_bio: String = "b".repeat(400);
    let state = RuntimeSettings::normalize(Some(&serde_json::json!({
        "profile": {
            "displayName": format!("   {long_name}  "),
            "handle": "@@Some_User!!",
            "bio": long_bio,
            "presence": "idle",
            "statusNote": "x".repeat(200)
        },
        "notifications": {"directMessages": "yes", "mentions": false},
        "privacy": {"dmPolicy": "nobody", "typingIndicators": false},
        "advanced": {"autoDownload": false}
    })));
    assert_eq!(state.profile.display_name.chars().count(), 48);
    assert_eq!(state.profile.handle, "some_user");
    assert_eq!(state.profile.bio.chars().count(), 160);
    assert_eq!(state.profile.status_note.chars().count(), 80);
    assert_eq!(state.profile.presence, PresenceStatus::Idle);
    assert!(state.notifications.direct_messages); // non-bool falls back
    assert!(!state.notifications.mentions);
    assert!(!state.privacy.typing_indicators);
    assert_eq!(state.privacy.dm_policy, DmPolicy::Nobody);
    assert!(!state.advanced.auto_download);
    assert_eq!(
        RuntimeSettings::from_json_lossy(Some("bad")).profile,
        RuntimeSettings::default().profile
    );
    assert_eq!(normalize_handle("@@@", "fallback"), "fallback");

    // Legacy appearance migration.
    let legacy = AppearancePreferences::normalize(Some(&serde_json::json!({
        "palette": "unknown",
        "themeMode": "system",
        "radius": "round",
        "density": "compact",
        "bubbleStyle": "outline",
        "bubbleMine": false,
        "fontSizeMessage": 99.0,
        "fontSizeUi": 1.0,
        "language": "fr"
    })));
    assert_eq!(legacy.palette, PaletteId::Notebook);
    assert_eq!(legacy.theme_mode, ThemeMode::System);
    assert_eq!(legacy.radius, RadiusId::Round);
    assert_eq!(legacy.text_density, 90);
    assert_eq!(legacy.bubble_style_mine, BubbleStyleId::None);
    assert_eq!(legacy.bubble_style_other, BubbleStyleId::Outline);
    assert_eq!(legacy.font_size_message, 36.0);
    assert_eq!(legacy.font_size_ui, 6.0);
    assert_eq!(legacy.language, LanguageId::Fr);
    assert_eq!(legacy.density(), DensityId::Compact);
    assert_eq!(
        AppearancePreferences::normalize(Some(&serde_json::json!({
            "messageLayout": "teams"
        })))
        .message_layout,
        MessageLayoutId::Bubbles
    );
    assert_eq!(
        AppearancePreferences::from_json_lossy(Some("nope")),
        AppearancePreferences::default()
    );
}

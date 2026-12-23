//! Atomic file storage, profile cancel and localized status tests.

use super::*;

#[test]
fn storage_is_atomic_versioned_migrated_and_permissions_are_private() {
    let dir = std::env::temp_dir().join(format!("opencode-rune-settings-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("settings.json");

    // Fresh install: Notebook light, no demo profile.
    let fresh = SettingsController::new(Box::new(FileSettingsStorage::new(&path)));
    assert_eq!(fresh.state().appearance.palette, PaletteId::Notebook);
    assert_eq!(fresh.state().appearance.theme_mode, ThemeMode::Light);
    assert_eq!(fresh.state().runtime.profile.display_name, "");
    assert_eq!(fresh.state().runtime.profile.handle, "");

    // Explicit saved values survive reload.
    let mut controller = SettingsController::new(Box::new(FileSettingsStorage::new(&path)));
    controller
        .dispatch(Action::SetPalette(PaletteId::Slack))
        .unwrap();
    controller
        .dispatch(Action::SetThemeMode(ThemeMode::Dark))
        .unwrap();
    controller
        .dispatch(Action::SetDisplayName("Mai".into()))
        .unwrap();
    controller
        .dispatch(Action::SetPushPermission(PushPermission::Granted))
        .unwrap();
    controller
        .dispatch(Action::RegisterPush(
            PushRegistration::new(PushPlatformId::Ios, "tok-secret-9999", "dev-1").unwrap(),
        ))
        .unwrap();
    let raw = std::fs::read_to_string(&path).unwrap();
    assert!(raw.contains("\"schemaVersion\":2"), "{raw}");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let dir_mode = std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);
    }
    let leftover: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
        .collect();
    assert!(leftover.is_empty(), "temp files must be renamed or removed");

    let reloaded = SettingsController::new(Box::new(FileSettingsStorage::new(&path)));
    assert_eq!(reloaded.state().appearance.palette, PaletteId::Slack);
    assert_eq!(reloaded.state().appearance.theme_mode, ThemeMode::Dark);
    assert_eq!(reloaded.state().runtime.profile.display_name, "Mai");
    assert_eq!(reloaded.state().push.permission, PushPermission::Granted);
    assert!(reloaded.state().push.is_registered());

    // Legacy v1 old default migrates to Notebook light.
    let legacy_path = dir.join("legacy.json");
    std::fs::write(
        &legacy_path,
        r#"{"settings":{},"appearance":{"palette":"discord","themeMode":"dark"}}"#,
    )
    .unwrap();
    let legacy = SettingsController::new(Box::new(FileSettingsStorage::new(&legacy_path)));
    assert_eq!(legacy.state().appearance.palette, PaletteId::Notebook);
    assert_eq!(legacy.state().appearance.theme_mode, ThemeMode::Light);

    // Explicit old non-default stays as saved.
    let explicit_path = dir.join("explicit.json");
    std::fs::write(
        &explicit_path,
        r#"{"appearance":{"palette":"slack","themeMode":"dark","fontSizeMessage":16.0}}"#,
    )
    .unwrap();
    let explicit = SettingsController::new(Box::new(FileSettingsStorage::new(&explicit_path)));
    assert_eq!(explicit.state().appearance.palette, PaletteId::Slack);
    assert_eq!(explicit.state().appearance.theme_mode, ThemeMode::Dark);
    assert_eq!(explicit.state().appearance.font_size_message, 16.0);

    // Corrupt file is quarantined with an error status, not silently dropped.
    let corrupt_path = dir.join("corrupt.json");
    std::fs::write(&corrupt_path, "{ nope").unwrap();
    let broken = SettingsController::new(Box::new(FileSettingsStorage::new(&corrupt_path)));
    assert_eq!(broken.state().appearance, AppearancePreferences::default());
    assert!(!corrupt_path.exists());
    let backups: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().contains("corrupt-"))
        .collect();
    assert_eq!(backups.len(), 1);
    assert_eq!(
        broken.state().status.as_ref().unwrap().tone,
        StatusTone::Error
    );
    assert!(
        broken
            .state()
            .status
            .as_ref()
            .unwrap()
            .text
            .contains("corrupt")
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn profile_cancel_restores_remote_identity_and_clears_local_draft() {
    let mut controller = SettingsController::in_memory();
    controller
        .dispatch(Action::SetUserProfile(UserProfile {
            id: "u1".into(),
            handle: "ada".into(),
            display_name: "Ada".into(),
            avatar_url: String::new(),
            team: String::new(),
            email: None,
            email_verified: false,
            mfa_enabled: false,
            created_at_ms: 0,
        }))
        .unwrap();
    controller
        .dispatch(Action::SetDisplayName("Draft Name".into()))
        .unwrap();
    controller
        .dispatch(Action::SetHandle("@draft".into()))
        .unwrap();
    controller.dispatch(Action::SetBio("bio".into())).unwrap();
    controller
        .dispatch(Action::SetStatusNote("busy".into()))
        .unwrap();
    controller.dispatch(Action::ResetProfile).unwrap();
    let p = &controller.state().runtime.profile;
    assert_eq!(p.display_name, "Ada");
    assert_eq!(p.handle, "ada");
    assert!(p.bio.is_empty());
    assert!(p.status_note.is_empty());
}

#[test]
fn status_messages_follow_selected_language() {
    let mut state = SettingsState::default();
    state.apply(Action::SetLanguage(LanguageId::Ja)).unwrap();
    state.apply(Action::SaveProfile).unwrap();
    let text = &state.status.as_ref().unwrap().text;
    assert!(text.contains("プロフィール"), "unexpected status: {text}");
    state.apply(Action::ResetProfile).unwrap();
    let text = &state.status.as_ref().unwrap().text;
    assert!(text.contains("プロフィール"), "unexpected status: {text}");
}

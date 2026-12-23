//! Shortcut resolution, section metadata and state action tests.

use super::*;

#[test]
fn shortcuts_have_no_conflicts_and_resolve_per_scope() {
    let specs = shortcuts();
    assert!(!specs.is_empty());
    assert_eq!(
        find_shortcut_conflicts(&specs),
        vec![],
        "built-in shortcut registry must be conflict-free"
    );
    assert!(specs
        .iter()
        .any(|s| s.action == ShortcutAction::SearchMessages && s.scope == ShortcutScope::Global));
    assert!(specs.iter().any(|s| s.action == ShortcutAction::InsertLink
        && s.scope == ShortcutScope::MarkdownEditor
        && s.chord.display() == "Ctrl/⌘+K"));

    let mod_k = KeyChord::parse("Mod+K").unwrap();
    assert_eq!(mod_k.canonical(), "mod+k");
    assert_eq!(mod_k.display(), "Ctrl/⌘+K");
    assert_eq!(KeyChord::parse("⌘K").unwrap().canonical(), "mod+k");
    assert_eq!(KeyChord::parse("ctrl+k").unwrap().canonical(), "mod+k");
    assert_eq!(
        KeyChord::parse("Shift+Enter").unwrap().canonical(),
        "shift+enter"
    );
    assert_eq!(KeyChord::parse("Escape").unwrap().display(), "Esc");
    assert_eq!(
        KeyChord::parse("ArrowDown").unwrap().canonical(),
        "arrowdown"
    );

    assert_eq!(
        resolve_shortcut(ShortcutScope::Global, "k", true, false, false, false),
        Some(ShortcutAction::SearchMessages)
    );
    assert_eq!(
        resolve_shortcut(
            ShortcutScope::MarkdownEditor,
            "k",
            false,
            true,
            false,
            false
        ),
        Some(ShortcutAction::InsertLink)
    );
    assert_eq!(
        resolve_shortcut(ShortcutScope::Document, "s", true, false, false, false),
        Some(ShortcutAction::SaveDocument)
    );
    assert_eq!(
        resolve_shortcut(ShortcutScope::Composer, "Enter", false, false, false, false),
        Some(ShortcutAction::SendMessage)
    );
    assert_eq!(
        resolve_shortcut(ShortcutScope::Global, "Escape", false, false, false, false),
        Some(ShortcutAction::DismissOverlay)
    );

    // Two unconditional bindings on one chord in the same scope conflict.
    let a = ShortcutSpec {
        action: ShortcutAction::Bold,
        scope: ShortcutScope::MarkdownEditor,
        chord: KeyChord::parse("Mod+B").unwrap(),
        condition: None,
        listed: true,
    };
    let b = ShortcutSpec {
        action: ShortcutAction::Italic,
        scope: ShortcutScope::MarkdownEditor,
        chord: KeyChord::parse("Mod+B").unwrap(),
        condition: None,
        listed: true,
    };
    let conflicts = find_shortcut_conflicts(&[a, b]);
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0].scope, ShortcutScope::MarkdownEditor);
    assert_eq!(conflicts[0].chord, "mod+b");
    assert_eq!(conflicts[0].actions.len(), 2);

    // Send-key strategy mirrors web send-strategy.ts.
    assert!(should_send_on_key(
        SendModeId::Enter,
        "Enter",
        false,
        false,
        false,
        false
    ));
    assert!(!should_send_on_key(
        SendModeId::Enter,
        "Enter",
        true,
        false,
        false,
        false
    ));
    assert!(!should_send_on_key(
        SendModeId::Enter,
        "Enter",
        false,
        false,
        false,
        true
    ));
    assert!(!should_send_on_key(
        SendModeId::Editor,
        "Enter",
        false,
        false,
        false,
        false
    ));
    assert!(should_send_on_key(
        SendModeId::Editor,
        "Enter",
        false,
        true,
        false,
        false
    ));
    assert!(should_send_on_key(
        SendModeId::Editor,
        "Enter",
        false,
        false,
        true,
        false
    ));
}

#[test]
fn section_metadata_search_and_grouping() {
    for section in SettingsSection::ALL {
        let meta = section.meta();
        assert_eq!(meta.id, section);
        assert_eq!(SettingsSection::from_id(section.id()), Some(section));
        assert!(!meta.label.is_empty());
        assert!(!meta.description.is_empty());
        assert!(!meta.keywords.is_empty());
        assert_eq!(section.group(), meta.group);
    }
    assert_eq!(
        search_settings_sections("").len(),
        SettingsSection::ALL.len()
    );
    let hits = search_settings_sections("palette");
    assert!(hits.contains(&SettingsSection::Appearance));
    let hits = search_settings_sections("keyboard");
    assert!(hits.contains(&SettingsSection::Shortcuts));
    assert!(search_settings_sections("zzzzzz").is_empty());
    let grouped = group_settings_sections(&search_settings_sections(""));
    assert_eq!(grouped.len(), 2);
    assert_eq!(grouped[0].0, SettingsGroup::Personal);
    assert_eq!(grouped[1].0, SettingsGroup::Workspace);
    assert_eq!(
        grouped
            .iter()
            .map(|(_, _, items)| items.len())
            .sum::<usize>(),
        SettingsSection::ALL.len()
    );
}

#[test]
fn state_actions_cover_sections_defaults_and_sync() {
    let mut state = SettingsState::new();
    assert_eq!(state.selected_section, SettingsSection::Appearance);
    state
        .apply(Action::SelectSection(SettingsSection::Notifications))
        .unwrap();
    assert_eq!(state.selected_section, SettingsSection::Notifications);
    state.apply(Action::SetLanguage(LanguageId::Ja)).unwrap();
    assert_eq!(state.language(), LanguageId::Ja);
    state.apply(Action::SetPalette(PaletteId::Mono)).unwrap();
    state.apply(Action::SetThemeMode(ThemeMode::Light)).unwrap();
    state.apply(Action::SetSystemDark(true)).unwrap();
    assert_eq!(state.active_theme().id, "mono-light");
    assert!(!state.active_tokens().dark);
    state
        .apply(Action::ApplyRemotePreferences {
            appearance: AppearancePreferences::default(),
            version: 4,
        })
        .unwrap();
    assert_eq!(state.preferences_version, 4);
    assert!(!state.preferences_dirty);
    state.apply(Action::SetFontSizeMessage(13.5)).unwrap();
    assert!(!state.preferences_dirty);

    // Profile save sanitizes and keeps runtime settings once set.
    state
        .apply(Action::SetDisplayName("  Ada Lovelace  ".into()))
        .unwrap();
    state.apply(Action::SaveProfile).unwrap();
    assert_eq!(state.runtime.profile.display_name, "Ada Lovelace");
    state
        .apply(Action::SetUserProfile(UserProfile {
            id: "u_1".into(),
            handle: "ada".into(),
            display_name: "Ada".into(),
            avatar_url: "https://example/a.png".into(),
            team: "engineering".into(),
            email: Some("ada@example.com".into()),
            email_verified: true,
            mfa_enabled: true,
            created_at_ms: 123,
        }))
        .unwrap();
    assert!(state.security.mfa_enabled);
    assert!(state.security.email_verified);
    assert_eq!(state.security.email.as_deref(), Some("ada@example.com"));
    state
        .apply(Action::SetSessions(vec![SessionSummary {
            id: "s_1".into(),
            current: true,
            ..Default::default()
        }]))
        .unwrap();
    assert_eq!(state.security.active_sessions, Some(1));
    assert_eq!(state.security.current_session_id.as_deref(), Some("s_1"));

    // Workspace draft saves locally when the server is offline.
    state
        .apply(Action::SetWorkspaces {
            workspaces: vec![
                WorkspaceSettings {
                    id: "ws_1".into(),
                    name: "Design".into(),
                    initials: "D".into(),
                    tone: "accent".into(),
                    role: "owner".into(),
                    owner_id: "u_1".into(),
                    member_count: 3,
                    ..Default::default()
                },
                WorkspaceSettings {
                    id: "ws_2".into(),
                    name: "Ops".into(),
                    initials: "O".into(),
                    tone: "neutral".into(),
                    role: "member".into(),
                    owner_id: "u_2".into(),
                    member_count: 1,
                    ..Default::default()
                },
            ],
            active_workspace_id: Some("ws_1".into()),
        })
        .unwrap();
    assert_eq!(state.active_workspace_id.as_deref(), Some("ws_1"));
    assert_eq!(state.workspace_draft.as_ref().unwrap().name, "Design");
    state.apply(Action::SelectWorkspace("ws_2".into())).unwrap();
    assert_eq!(state.active_workspace().unwrap().id, "ws_2");
    assert!(!state.active_workspace().unwrap().can_edit_general());
    state
        .apply(Action::UpdateWorkspaceDraft(WorkspaceGeneralDraft {
            name: "Operations".into(),
            tone: "warning".into(),
            ..state.workspace_draft.clone().unwrap()
        }))
        .unwrap();
    state.apply(Action::SaveWorkspaceGeneralDraft).unwrap();
    assert_eq!(state.workspaces[1].name, "Operations");
    assert_eq!(state.workspaces[1].tone, "warning");
    assert_eq!(state.status.as_ref().unwrap().tone, StatusTone::Ok);

    // Invalid tone is rejected with an error status.
    state
        .apply(Action::UpdateWorkspaceDraft(WorkspaceGeneralDraft {
            tone: "neon".into(),
            ..state.workspace_draft.clone().unwrap()
        }))
        .unwrap();
    assert!(state.apply(Action::SaveWorkspaceGeneralDraft).is_err());
    assert_eq!(state.status.as_ref().unwrap().tone, StatusTone::Error);

    state.apply(Action::ResetAll).unwrap();
    assert_eq!(state.runtime, RuntimeSettings::default());
    assert_eq!(state.appearance, AppearancePreferences::default());

    // Idempotency keys are valid and unique.
    let mut controller = SettingsController::in_memory();
    let first = controller.next_request_id();
    let second = controller.next_request_id();
    assert_ne!(first, second);
    assert_eq!(validate_client_request_id(&first), Ok(()));
    assert_eq!(validate_client_request_id(&second), Ok(()));

    // Persisted envelope lossy decode.
    let decoded = PersistedSettings::decode(Some(
        r#"{"settings":{"profile":{"displayName":"Zed"}},"appearance":{"palette":"slack"},"pushRegistration":{"platform":"web","token":"tok","deviceId":""}}"#,
    ));
    assert_eq!(decoded.settings.profile.display_name, "Zed");
    assert_eq!(decoded.appearance.palette, PaletteId::Slack);
    assert_eq!(decoded.push_registration.as_ref().unwrap().token, "tok");
}

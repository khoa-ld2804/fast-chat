//! Compile + headless runtime smoke tests for the responsive Settings view.
//! Exercises Rune layout (desktop rail + mobile stacked) and press handlers
//! without a window server, and verifies all sections render.

use chat_settings::{
    Action, LanguageId, PaletteId, PushPayload, PushPayloadKind, PushPlatformId, PushRegistration,
    RelativeTimeUnit, SecuritySummary, SettingsController, SettingsSection, SettingsState,
    ThemeMode, UserProfile, WorkspaceSettings, format_relative_time, has_translation, t, view,
    view_host,
};
use chat_ui::theme::ChatTokens;
use rune::{Cx, El, Env, Runtime};

fn desktop_view(controller: &SettingsController, _cx: &mut Cx<SettingsController>) -> El {
    view(controller, false)
}

fn compact_view(controller: &SettingsController, _cx: &mut Cx<SettingsController>) -> El {
    view(controller, true)
}

fn state_view(state: &SettingsState, _cx: &mut Cx<SettingsState>) -> El {
    let tokens: ChatTokens = state.active_tokens();
    view_host(state, &tokens, false)
}

fn seeded_controller() -> SettingsController {
    let mut controller = SettingsController::in_memory();
    controller
        .dispatch(Action::SetUserProfile(UserProfile {
            id: "u_1".into(),
            handle: "alex".into(),
            display_name: "Alex Kim".into(),
            avatar_url: "".into(),
            team: "design".into(),
            email: Some("alex@example.com".into()),
            email_verified: true,
            mfa_enabled: true,
            created_at_ms: 0,
        }))
        .unwrap();
    controller
        .dispatch(Action::SetWorkspaces {
            workspaces: vec![WorkspaceSettings {
                id: "ws_1".into(),
                name: "Design".into(),
                initials: "D".into(),
                tone: "accent".into(),
                domain: "design.local".into(),
                invite_code: "INVITE".into(),
                role: "owner".into(),
                member_count: 4,
                owner_id: "u_1".into(),
            }],
            active_workspace_id: Some("ws_1".into()),
        })
        .unwrap();
    controller
}

#[test]
fn desktop_settings_renders_every_section_in_bounds() {
    for (index, section) in SettingsSection::ALL.into_iter().enumerate() {
        let mut controller = seeded_controller();
        controller.dispatch(Action::SelectSection(section)).unwrap();
        let mut rt = Runtime::new(
            controller,
            desktop_view,
            (1280.0, 800.0),
            Env::new(index % 2 == 0, 1.0),
        );
        rt.frame(0.0);
        assert!(
            rt.find("settings-screen").is_some(),
            "settings root missing for {section:?}"
        );
        assert!(
            rt.find("settings-header").is_some(),
            "settings header missing for {section:?}"
        );
        assert!(rt.find("settings-desktop").is_some());
        let (rect, _) = rt
            .presented("settings-screen")
            .expect("settings-screen laid out");
        assert!(
            rect[0] >= 0.0 && rect[0] + rect[2] <= 1280.0,
            "{section:?} overflow: {rect:?}"
        );
        assert!(
            rect[1] >= 0.0 && rect[1] + rect[3] <= 800.0,
            "{section:?} overflow: {rect:?}"
        );
    }
}

#[test]
fn mobile_compact_settings_stacks_without_horizontal_overflow() {
    for section in [
        SettingsSection::Account,
        SettingsSection::Appearance,
        SettingsSection::Notifications,
        SettingsSection::Shortcuts,
        SettingsSection::General,
    ] {
        let mut controller = seeded_controller();
        controller.dispatch(Action::SelectSection(section)).unwrap();
        let mut rt = Runtime::new(
            controller,
            compact_view,
            (390.0, 844.0),
            Env::new(false, 2.0),
        );
        rt.frame(0.0);
        assert!(rt.find("settings-screen").is_some());
        assert!(rt.find("settings-compact").is_some());
        assert!(rt.find("settings-section-chips").is_some());
        let (rect, _) = rt.presented("settings-screen").expect("root laid out");
        assert!(
            rect[0] >= 0.0 && rect[0] + rect[2] <= 390.0,
            "{section:?} overflow: {rect:?}"
        );
    }
}

#[test]
fn palette_and_toggles_are_interactive_through_runes_runtime() {
    let mut controller = SettingsController::in_memory();
    controller
        .dispatch(Action::SelectSection(SettingsSection::Appearance))
        .unwrap();
    let mut rt = Runtime::new(
        controller,
        desktop_view,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    assert!(rt.find("settings-palette-discord").is_some());
    assert!(rt.find("settings-palette-notebook").is_some());
    assert!(rt.find("settings-theme-mode-system").is_some());
    assert!(rt.find("settings-toggle-reduce-motion").is_some());
    let (x, y) = rt
        .find("settings-palette-notebook")
        .expect("notebook palette card");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.state().appearance.palette, PaletteId::Notebook);

    let (x, y) = rt.find("settings-theme-mode-light").expect("light mode");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.state().appearance.theme_mode, ThemeMode::Light);
    assert!(!rt.state.state().active_tokens().dark);

    // Navigation rail switches sections.
    let (x, y) = rt
        .find("settings-nav-notifications")
        .expect("notifications nav row");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(
        rt.state.state().selected_section,
        SettingsSection::Notifications
    );
    assert!(rt.find("settings-notifications-panel").is_some());

    // Toggle switches via press action and preserves accessible switch role.
    let (x, y) = rt
        .find("settings-notify-dms")
        .expect("direct messages toggle");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(!rt.state.state().runtime.notifications.direct_messages);
}

#[test]
fn settings_state_itself_implements_settings_host() {
    let mut state = SettingsState::new();
    let _ = state.apply(Action::SetSecuritySummary(SecuritySummary {
        mfa_enabled: true,
        email_verified: false,
        email: None,
        active_sessions: Some(2),
        current_session_id: Some("s_1".into()),
    }));
    state
        .apply(Action::SelectSection(SettingsSection::Security))
        .unwrap();
    let mut rt = Runtime::new(state, state_view, (1024.0, 720.0), Env::new(false, 1.0));
    rt.frame(0.0);
    assert!(rt.find("settings-security-panel").is_some());
}

#[test]
fn auxiliary_exports_are_usable_from_view_consumers() {
    assert_eq!(
        format_relative_time(chat_settings::LanguageId::En, -2, RelativeTimeUnit::Minute),
        "2 minutes ago"
    );
    let _ = chat_settings::translate(chat_settings::LanguageId::En, "settings.title", &[]);
    let _ = chat_ui::theme::scale::SPACE_4;
}

#[test]
fn every_view_translation_key_exists_in_all_locales() {
    let source = include_str!("../src/view.rs");
    let mut checked = 0;
    for prefix in ["\"settings.", "\"common.", "\"app."] {
        let mut rest = source;
        while let Some(start) = rest.find(prefix) {
            rest = &rest[start + 1..];
            let Some(end) = rest.find('"') else { break };
            let key = &rest[..end];
            rest = &rest[end..];
            if !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '.') {
                continue;
            }
            checked += 1;
            for locale in LanguageId::ALL {
                assert!(
                    has_translation(locale, key),
                    "key {key} missing from {:?} dictionary",
                    locale
                );
            }
        }
    }
    assert!(checked > 150, "expected many view keys, scanned {checked}");
}

#[test]
fn language_switch_localizes_rendered_settings() {
    for locale in [
        LanguageId::Vi,
        LanguageId::Ja,
        LanguageId::Es,
        LanguageId::Fr,
        LanguageId::Zh,
    ] {
        let mut state = SettingsState::new();
        state.apply(Action::SetLanguage(locale)).unwrap();
        state
            .apply(Action::SelectSection(SettingsSection::Account))
            .unwrap();
        let mut rt = Runtime::new(state, state_view, (1024.0, 720.0), Env::new(false, 1.0));
        rt.frame(0.0);
        let texts: Vec<String> = rt
            .elements()
            .into_iter()
            .filter_map(|element| element.text)
            .collect();
        let title = t(locale, "settings.accountTitle");
        let local_only = t(locale, "settings.localOnly");
        assert!(
            texts.iter().any(|text| text == &title),
            "{locale:?} missing localized account title {title:?}"
        );
        assert!(
            texts.iter().any(|text| text == &local_only),
            "{locale:?} missing local-only caption {local_only:?}"
        );
        assert!(
            !texts.iter().any(|text| text == "Account & Profile"),
            "{locale:?} leaked English account title"
        );
    }
}

#[test]
fn push_token_device_and_payload_content_are_masked_in_view() {
    let token = "secret-push-token-1234567890abcd";
    let device = "secret-device-identifier-9876wxyz";
    let mut state = SettingsState::new();
    state
        .apply(Action::SelectSection(SettingsSection::Notifications))
        .unwrap();
    state
        .apply(Action::RegisterPush(PushRegistration {
            platform: PushPlatformId::Web,
            token: token.into(),
            device_id: device.into(),
        }))
        .unwrap();
    state
        .apply(Action::ReceivePushPayload(PushPayload {
            kind: PushPayloadKind::Message,
            title: "Top secret title".into(),
            body: "Private message body".into(),
            ..Default::default()
        }))
        .unwrap();
    let mut rt = Runtime::new(state, state_view, (1024.0, 720.0), Env::new(false, 1.0));
    rt.frame(0.0);
    let texts: Vec<String> = rt
        .elements()
        .into_iter()
        .filter_map(|element| element.text)
        .collect();
    assert!(
        texts.iter().any(|text| text.contains("••••abcd")),
        "masked token with last 4 chars should render"
    );
    for secret in [token, device, "Top secret title", "Private message body"] {
        assert!(
            !texts.iter().any(|text| text.contains(secret)),
            "secret leaked into view: {secret}"
        );
    }
}

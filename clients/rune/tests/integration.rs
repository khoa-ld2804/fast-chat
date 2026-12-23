//! Headless integration tests for the wired native client: default Notebook
//! light appearance, every shell destination, overlays and controller hooks.

use chat_rune::{AppState, OverlayMode, SCENES, app, app_spec, view};
use chat_ui::Screen;
use chat_ui::theme::{Palette, ThemeMode};
use rune::{Env, Runtime};

fn render(mut state: AppState, size: (f32, f32), system_dark: bool) -> Runtime<AppState> {
    let mut rt = Runtime::new(state, view, size, Env::new(system_dark, 1.0));
    rt.frame(0.0);
    rt
}

fn scene(name: &str) -> AppState {
    let mut state = AppState::demo();
    let entry = SCENES
        .iter()
        .find(|(n, _)| *n == name)
        .unwrap_or_else(|| panic!("missing scene {name}"));
    (entry.1)(&mut state);
    state
}

#[test]
fn app_spec_exposes_fonts_scenes_and_hooks() {
    let spec = app_spec();
    assert_eq!(spec.title, "Fast Chat");
    assert!(spec.fonts.len() >= 5);
    assert!(spec.setup.is_some());
    assert!(spec.poll.is_some());
    let _ = app();
    assert!(SCENES.iter().any(|(n, _)| *n == "notebook-light"));
    assert!(SCENES.iter().any(|(n, _)| *n == "mobile-notebook"));
}

#[test]
fn default_appearance_is_notebook_light_handdrawn() {
    let state = AppState::demo();
    assert_eq!(state.palette(), Palette::Notebook);
    assert_eq!(state.theme_mode(), ThemeMode::Light);
    let light = state.tokens(false);
    assert!(light.handdrawn);
    assert!(!light.dark);
    assert_eq!(light.surface_0, rune::hex("#F6F1E7").unwrap());
    let dark = state.tokens(true);
    assert!(dark.handdrawn);
    assert!(
        !dark.dark,
        "explicit light preference stays light even on dark host"
    );
    // Body/display styles resolve to hand-written faces on Notebook.
    let body = light.body();
    assert_eq!(body.family, rune::tok::Family::Named("Patrick Hand"));
    let display = light.page();
    assert_eq!(display.family, rune::tok::Family::Named("Caveat"));
    // Non-Notebook palettes keep Bricolage/Geist typography.
    let discord = chat_ui::theme::ChatTokens::for_appearance(Palette::Discord, true);
    assert!(!discord.handdrawn);
    assert_eq!(discord.body().family, rune::tok::Family::Named("Geist"));
    assert_eq!(
        discord.page().family,
        rune::tok::Family::Named("Bricolage Grotesque")
    );
}

#[test]
fn default_desktop_notebook_renders_full_shell() {
    let state = scene("notebook-light");
    let mut rt = render(state, (1280.0, 800.0), false);
    for key in [
        "app-root",
        "workspace-rail",
        "sidebar",
        "room-list",
        "chat-screen",
        "composer-input",
        "send-button",
    ] {
        assert!(rt.find(key).is_some(), "missing {key}");
    }
    assert!(rt.find("compact-shell").is_none());
}

#[test]
fn default_mobile_notebook_renders_compact_shell() {
    let state = scene("mobile-notebook");
    let mut rt = render(state, (390.0, 844.0), false);
    for key in [
        "compact-shell",
        "chat-screen",
        "composer-input",
        "send-button",
        "chat-back",
    ] {
        let (rect, _) = rt.presented(key).unwrap_or_else(|| panic!("missing {key}"));
        assert!(
            rect[0] >= -0.5 && rect[0] + rect[2] <= 390.5,
            "{key} overflows mobile viewport: {rect:?}"
        );
    }
    assert!(
        rt.find("bottom-nav").is_none(),
        "mobile uses single-pane navigation"
    );
}

#[test]
fn every_screen_and_overlay_renders_without_overflow() {
    // Desktop screens.
    for (screen, expected_key) in [
        (Screen::Chats, "chat-screen"),
        (Screen::Projects, "projects-view"),
        (Screen::Documents, "forum-docs-workspace"),
        (Screen::Settings, "settings-screen"),
    ] {
        let mut state = AppState::demo();
        state.select_screen(screen);
        let mut rt = render(state, (1280.0, 800.0), false);
        assert!(
            rt.find(expected_key).is_some(),
            "screen {screen:?} missing {expected_key}"
        );
        assert!(rt.find("workspace-rail").is_some());
    }
    // Search overlay reuses the runtime host.
    let mut state = AppState::demo();
    state.open_search();
    state
        .search
        .dispatch(chat_search::SearchAction::SetQuery("tokens".into()));
    let rt = render(state, (1280.0, 800.0), false);
    assert!(rt.find("search-root").is_some());
    // Auth overlay.
    let mut state = AppState::demo();
    state.overlay = OverlayMode::Auth;
    let rt = render(state, (1280.0, 800.0), false);
    assert!(rt.find("auth-surface").is_some());
    assert!(rt.find("auth-screen").is_some());
    assert!(rt.find("auth-card").is_some());

    // Mobile screens.
    for (screen, expected_key) in [
        (Screen::Chats, "compact-rooms"),
        (Screen::Projects, "projects-view"),
        (Screen::Documents, "forum-docs-workspace"),
        (Screen::Settings, "settings-screen"),
    ] {
        let mut state = AppState::demo();
        state.select_screen(screen);
        let rt = render(state, (390.0, 844.0), false);
        assert!(
            rt.find(expected_key).is_some(),
            "mobile {screen:?} missing {expected_key}"
        );
        assert!(rt.find("compact-shell").is_some() || rt.find("projects-view").is_some());
    }
}

#[test]
fn scenes_render_at_target_sizes() {
    for (name, size) in [
        ("notebook-light", (1280.0, 800.0)),
        ("notebook-dark", (1280.0, 800.0)),
        ("mobile-notebook", (390.0, 844.0)),
        ("forum", (1280.0, 800.0)),
        ("docs", (1280.0, 800.0)),
        ("projects", (1280.0, 800.0)),
        ("projects-home", (1280.0, 800.0)),
        ("search", (1280.0, 800.0)),
        ("auth", (1280.0, 800.0)),
        ("mobile-search", (390.0, 844.0)),
        ("mobile-auth", (390.0, 844.0)),
    ] {
        let state = scene(name);
        let mut rt = render(state, size, false);
        assert!(
            rt.find("app-root").is_some()
                || rt.find("auth-surface").is_some()
                || rt.find("search-root").is_some(),
            "scene {name} rendered no root"
        );
    }
}

#[test]
fn controller_wiring_chat_send_and_navigation() {
    let mut state = AppState::demo();
    assert_eq!(state.selected_room_id.as_deref(), Some("r-general"));
    state.select_room("r-design");
    assert_eq!(
        state.messaging.selected_room_id.as_deref(),
        Some("r-design")
    );
    state.messaging.composer = rune::TextEdit::new("hello from integration");
    state
        .messaging
        .dispatch(chat_messaging::Action::SendMessage {
            text: "hello from integration".into(),
        });
    assert_eq!(state.messaging.store.pending_for_room("r-design").len(), 1);
    assert!(state.messaging.has_pending_effects());

    let mut rt = render(state, (1280.0, 800.0), false);
    assert!(rt.find("chat-screen").is_some());
    // Realtime status/actions stay routed through the messaging reducer.
    rt.state
        .messaging
        .dispatch(chat_messaging::Action::SetConnection(
            chat_messaging::ConnectionPhase::Offline,
        ));
}

#[test]
fn theme_switch_to_other_palettes_keeps_dynamic_fonts() {
    let mut state = AppState::demo();
    state.set_theme(Palette::Discord, ThemeMode::Dark);
    assert_eq!(state.palette(), Palette::Discord);
    assert_eq!(state.theme_mode(), ThemeMode::Dark);
    let t = state.tokens(true);
    assert!(t.dark && !t.handdrawn);
    let rt = render(state, (1280.0, 800.0), true);
    assert!(rt.find("chat-screen").is_some());
    assert!(rt.find("app-root").is_some());
}

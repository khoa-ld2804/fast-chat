    use super::super::*;
    use chat_ui::Screen;
    use rune::{Env, Runtime};

    fn render(state: AppState, size: (f32, f32)) -> Runtime<AppState> {
        let mut rt = Runtime::new(state, view, size, Env::new(false, 1.0));
        rt.frame(0.0);
        rt
    }

    #[test]
    fn desktop_shell_adopts_kit_rail_search_room_and_user_rows() {
        let mut state = AppState::demo();
        state.select_screen(Screen::Chats);
        state.select_room("r-general");
        state.mobile_chat_open = false;
        let rt = render(state, (1280.0, 800.0));
        for key in [
            "workspace-rail",
            "rail-projects",
            "rail-documents",
            "rail-settings",
            "sidebar",
            "sidebar-search",
            "room-row-r-general",
            "sidebar-footer",
            "open-settings",
            "chat-screen",
        ] {
            assert!(rt.find(key).is_some(), "missing shell key {key}");
        }
    }

    #[test]
    fn compact_shell_adopts_kit_search_and_sidebar_rows() {
        let mut state = AppState::demo();
        state.select_screen(Screen::Chats);
        state.select_room("r-general");
        state.mobile_chat_open = false;
        let rt = render(state, (390.0, 844.0));
        for key in [
            "compact-shell",
            "sidebar-search",
            "room-row-r-general",
            "sidebar-footer",
            "open-settings",
        ] {
            assert!(rt.find(key).is_some(), "missing compact shell key {key}");
        }
    }

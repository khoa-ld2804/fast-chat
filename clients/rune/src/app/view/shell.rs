//! Desktop/compact shell chrome, keyboard shortcuts and app stack keys.

use super::*;

pub(super) fn app_stack_key(prefix: &str, id: &str, emit: &mut dyn FnMut(&str)) {
    const CAP: usize = 192;
    let n = prefix.len() + id.len();
    if n <= CAP {
        let mut buf = [0u8; CAP];
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        buf[prefix.len()..n].copy_from_slice(id.as_bytes());
        if let Ok(key) = std::str::from_utf8(&buf[..n]) {
            emit(key);
            return;
        }
    }
    emit(&format!("{prefix}{id}"));
}

pub(super) fn app_stack_index_key(prefix: &str, index: usize, emit: &mut dyn FnMut(&str)) {
    let mut digits = [0u8; 20];
    let mut n = 0;
    let mut value = index;
    loop {
        digits[n] = b'0' + (value % 10) as u8;
        n += 1;
        value /= 10;
        if value == 0 {
            break;
        }
    }
    let total = prefix.len() + n;
    let mut buf = [0u8; 64];
    if total <= buf.len() {
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        for i in 0..n {
            buf[prefix.len() + i] = digits[n - 1 - i];
        }
        if let Ok(key) = std::str::from_utf8(&buf[..total]) {
            emit(key);
        }
    }
}

pub(super) fn desktop_shell(state: &AppState, t: &ChatTokens) -> El {
    let rail = workspace_rail(state, t);
    let sidebar = sidebar(state, t);
    let main = main_pane(state, t, false);
    row()
        .key("desktop-shell")
        .w_full()
        .h_full()
        .child(rail)
        .child(sidebar)
        .child(col().grow(1.0).min_w(0.0).h_full().child(main))
}

pub(super) fn workspace_rail(state: &AppState, t: &ChatTokens) -> El {
    let mut rail = col()
        .key("workspace-rail")
        .w(scale::RAIL_WIDTH)
        .h_full()
        .pt(10.0)
        .gap(8.0)
        .items_center()
        .fill(t.surface_inset)
        .border_sides([0.0, 1.0, 0.0, 0.0], t.border_subtle);
    let workspaces = &state.settings.state().workspaces;
    let active_ws = state.settings.state().active_workspace_id.as_deref();
    if workspaces.is_empty() {
        rail = rail.child(workspace_tile(t, "D", true, 36.0).key("rail-workspace-active"));
    } else {
        for ws in workspaces.iter().take(3) {
            let active = active_ws == Some(ws.id.as_str())
                || (active_ws.is_none() && ws.id == workspaces[0].id);
            let initials = if ws.initials.is_empty() {
                ws.name.chars().take(1).collect()
            } else {
                ws.initials.clone()
            };
            let id = ws.id.clone();
            rail = rail.child(
                workspace_tile(t, initials, active, 36.0)
                    .key(format!("rail-workspace-{}", ws.id))
                    .role("button")
                    .label(format!("{} workspace", ws.name))
                    .on_press(move |s: &mut AppState| {
                        let _ = s
                            .settings
                            .dispatch(SettingsAction::SelectWorkspace(id.clone()));
                        s.projects
                            .pending_commands
                            .push(ProjectsCommand::LoadProjects {
                                workspace_id: id.clone(),
                                include_archived: false,
                            });
                    }),
            );
        }
    }
    rail = rail.child(el().w(20.0).h(1.0).fill(t.border_subtle));
    rail = rail.child(
        el().key("rail-add-workspace")
            .role("button")
            .label("Add workspace")
            .w(36.0)
            .h(36.0)
            .radius(10.0)
            .border(1.0, t.border_subtle)
            .center()
            .hover(t.surface_2)
            .child(icons::glyph(icons::PLUS, 16.0, t.text_tertiary)),
    );
    rail = rail.child(el().h(1.0).grow(1.0));
    let s = kit::Style::from_tokens(t);
    rail = rail.child(
        kit::rail_item(
            &s,
            icons::FOLDER,
            "Projects",
            state.screen == Screen::Projects,
        )
        .key("rail-projects")
        .on_press(|s: &mut AppState| s.select_screen(Screen::Projects)),
    );
    rail = rail.child(
        kit::rail_item(
            &s,
            icons::FILE_TEXT,
            "Documents",
            state.screen == Screen::Documents,
        )
        .key("rail-documents")
        .on_press(|s: &mut AppState| s.select_screen(Screen::Documents)),
    );
    rail = rail.child(
        kit::rail_item(
            &s,
            icons::SETTINGS,
            "Settings",
            state.screen == Screen::Settings,
        )
        .key("rail-settings")
        .on_press(|s: &mut AppState| s.select_screen(Screen::Settings)),
    );
    rail.pb(8.0)
}

pub(super) fn main_pane(state: &AppState, t: &ChatTokens, compact: bool) -> El {
    match state.screen {
        Screen::Chats => chat_pane(state, t, compact),
        Screen::Projects => chat_projects::view_with::<AppState>(state, t, compact),
        Screen::Documents => chat_forum_docs::view_host::<AppState>(state, t, compact),
        Screen::Settings => chat_settings::view::view_host::<AppState>(state, t, compact),
    }
}

pub(super) fn chat_pane(state: &AppState, t: &ChatTokens, compact: bool) -> El {
    chat_messaging::view_pane::<AppState>(state, t, compact)
}

pub(super) fn compact_shell(state: &AppState, t: &ChatTokens) -> El {
    let body = match state.screen {
        Screen::Chats => {
            // The chat pane back button clears `messaging.selected_room_id`
            // through the shared MessagingHost callback; gate on that value so
            // compact back navigation returns to the room list instead of a
            // dead-end "Pick a room" pane.
            if state.mobile_chat_open && state.messaging.selected_room_id.is_some() {
                chat_pane(state, t, true)
            } else {
                compact_chat_list(state, t)
            }
        }
        _ => main_pane(state, t, true),
    };
    col()
        .key("compact-shell")
        .w_full()
        .h_full()
        .fill(t.surface_0)
        .shape(t.paper_shape())
        .child(col().w_full().grow(1.0).min_h(0.0).child(body))
}

pub(super) fn compact_chat_list(state: &AppState, t: &ChatTokens) -> El {
    col()
        .key("compact-rooms")
        .w_full()
        .h_full()
        .fill(t.surface_1)
        .child(sidebar(state, t).w_full().key("compact-sidebar"))
}

/// Root key handler (search overlay shortcuts + Esc).
pub fn on_key(state: &mut AppState, ev: &KeyEvent, tx: &mut Tx) -> bool {
    if state.search.is_open() {
        if chat_search::handle_key_event::<AppState>(state, ev) {
            tx.instant();
            return true;
        }
    }
    if ev.key == Key::Escape && state.overlay == OverlayMode::Auth {
        state.overlay = OverlayMode::None;
        tx.instant();
        return true;
    }
    false
}

/// Test helper: message queue check for live runs.
pub fn pending_send_count(state: &AppState) -> usize {
    state.messaging.store.pending().len()
}

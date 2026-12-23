//! Workspace rail and sidebar navigation.

use super::*;

pub(super) fn sidebar(state: &AppState, t: &ChatTokens) -> El {
    let ws_name = state
        .settings
        .state()
        .active_workspace()
        .map(|w| w.name.clone())
        .or_else(|| state.messaging.workspaces.first().map(|w| w.name.clone()))
        .unwrap_or_else(|| "Workspace".into());
    let ws_initials = state
        .settings
        .state()
        .active_workspace()
        .map(|w| w.initials.clone())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| ws_name.chars().take(1).collect());

    let mut root = col()
        .key("sidebar")
        .w(scale::SIDEBAR_WIDTH)
        .h_full()
        .fill(t.surface_1)
        .border_sides([0.0, 1.0, 0.0, 0.0], t.border_subtle);

    // Masthead: workspace tile + name + workspace dropdown (web 50px).
    root = root.child(
        row()
            .key("workspace-masthead")
            .w_full()
            .h(scale::HEADER_HEIGHT)
            .px(scale::SPACE_3)
            .gap(scale::SPACE_3)
            .items_center()
            .child(workspace_tile(t, ws_initials, true, 32.0))
            .child(
                col()
                    .gap(0.0)
                    .grow(1.0)
                    .min_w(0.0)
                    .child(
                        text("WORKSPACE")
                            .font(t.mono(8.0, 400.0))
                            .color(t.text_tertiary),
                    )
                    .child(
                        row()
                            .gap(4.0)
                            .items_center()
                            .child(
                                text(ws_name)
                                    .font(t.display(16.0, 700.0))
                                    .color(t.text_primary),
                            )
                            .child(icons::glyph(icons::CHEVRON_DOWN, 12.0, t.text_tertiary)),
                    ),
            ),
    );

    // Search trigger (web 32px field inside 12px gutters, 4px gap after masthead).
    let s = kit::Style::from_tokens(t);
    root = root.child(
        row()
            .w_full()
            .px(scale::SPACE_3)
            .pb(scale::SPACE_2)
            .pt(4.0)
            .child(
                kit::search_field(&s, "Search", Some("⌘K"))
                    .key("sidebar-search")
                    .on_press(|s: &mut AppState| s.open_search()),
            ),
    );

    // Shortcuts (web 28px rows, 10px horizontal padding, 14px glyphs).
    let mut nav = col().w_full().px(6.0).gap(1.0);
    for (key, label, screen, icon) in [
        ("nav-chats", "Browse channels", Screen::Chats, icons::LIST),
        (
            "nav-threads",
            "Threads",
            Screen::Chats,
            icons::MESSAGE_SQUARE,
        ),
        ("nav-mentions", "Mentions", Screen::Chats, icons::AT_SIGN),
        ("nav-projects", "Projects", Screen::Projects, icons::FOLDER),
    ] {
        let active = key == "nav-projects" && state.screen == Screen::Projects;
        let color = if active {
            t.text_primary
        } else {
            t.text_secondary
        };
        nav = nav.child(
            row()
                .role("button")
                .label(label)
                .key(key)
                .w_full()
                .h(28.0)
                .px(10.0)
                .gap(scale::SPACE_2)
                .items_center()
                .radius(4.0)
                .fill(if active { t.surface_2 } else { t.surface_1 })
                .hover(t.surface_2)
                .on_press(move |s: &mut AppState| s.select_screen(screen))
                .child(icons::glyph(icon, 14.0, t.text_tertiary))
                .child(text(label).font(t.label()).color(color)),
        );
    }
    root = root.child(nav);

    // Room list grouped by room kind (web 6px outer gutter, 28px rows).
    let list = col()
        .key("room-list")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .px(6.0)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    let selected = state.selected_room_id.clone().unwrap_or_default();
    let room_count = state.messaging.store.room_count();
    if room_count == 0 {
        root = root.child(list);
    } else {
        #[derive(Clone, Copy)]
        enum SidebarRoomSlot {
            Section(proto::RoomKind),
            Room(usize),
        }
        let mut slots = Vec::with_capacity(room_count + 3);
        for kind in [
            proto::RoomKind::Group,
            proto::RoomKind::Forum,
            proto::RoomKind::Document,
        ] {
            let start = slots.len();
            for index in 0..room_count {
                let matches = state
                    .messaging
                    .store
                    .room_at(index)
                    .is_some_and(|room| room.kind == kind as i32);
                if matches {
                    if slots.len() == start {
                        slots.push(SidebarRoomSlot::Section(kind));
                    }
                    slots.push(SidebarRoomSlot::Room(index));
                }
            }
        }
        let slots_key = Rc::new(slots);
        let slots_build = Rc::clone(&slots_key);
        let tokens = *t;
        let list_rows = col()
            .key("room-rows")
            .w_full()
            .gap(1.0)
            .growth(GrowthSpec::default())
            .virtual_keep_mounted_up_to(24)
            .virtual_rows_key_with(
                slots_key.len(),
                29.0,
                move |s: &AppState, index, emit| match slots_key.get(index).copied() {
                    Some(SidebarRoomSlot::Section(proto::RoomKind::Group)) => {
                        emit("room-section-channels")
                    }
                    Some(SidebarRoomSlot::Section(proto::RoomKind::Forum)) => {
                        emit("room-section-forums")
                    }
                    Some(SidebarRoomSlot::Section(proto::RoomKind::Document)) => {
                        emit("room-section-documents")
                    }
                    Some(SidebarRoomSlot::Section(_)) => emit("room-section-other"),
                    Some(SidebarRoomSlot::Room(room_index)) => {
                        match s.messaging.store.room_at(room_index) {
                            Some(room) => app_stack_key("room-row-", &room.id, emit),
                            None => app_stack_index_key("room-missing-", index, emit),
                        }
                    }
                    None => app_stack_index_key("room-missing-", index, emit),
                },
                move |s: &AppState, index| {
                    let Some(slot) = slots_build.get(index).copied() else {
                        return col().key("room-missing").w_full();
                    };
                    match slot {
                        SidebarRoomSlot::Section(kind) => {
                            let title = match kind {
                                proto::RoomKind::Group => "CHANNELS",
                                proto::RoomKind::Forum => "FORUMS",
                                proto::RoomKind::Document => "DOCUMENTS",
                                _ => return col().key("room-missing").w_full(),
                            };
                            row()
                                .key("room-section")
                                .w_full()
                                .px(8.0)
                                .pt(12.0)
                                .pb(2.0)
                                .gap(4.0)
                                .items_center()
                                .child(icons::glyph(
                                    icons::CHEVRON_DOWN,
                                    10.0,
                                    tokens.text_tertiary,
                                ))
                                .child(
                                    text(title)
                                        .font(tokens.mono(8.5, 500.0))
                                        .color(tokens.text_tertiary),
                                )
                        }
                        SidebarRoomSlot::Room(room_index) => {
                            let Some(room) = s.messaging.store.room_at(room_index) else {
                                return col().key("room-missing").w_full();
                            };
                            let active = room.id == selected && s.screen == Screen::Chats;
                            let unread = s.messaging.store.unread_cached(&room.id);
                            let name = if room.name.is_empty() {
                                "Untitled".to_string()
                            } else {
                                room.name.clone()
                            };
                            let icon = match proto::RoomKind::try_from(room.kind) {
                                Ok(proto::RoomKind::Forum) => icons::MESSAGE_SQUARE,
                                Ok(proto::RoomKind::Document) => icons::FILE_TEXT,
                                _ => icons::HASH,
                            };
                            let room_id = room.id.clone();
                            kit::room_row(
                                &kit::Style::from_tokens(&tokens),
                                kit::RoomRow::new(name)
                                    .glyph(icon)
                                    .unread(unread.min(u32::MAX as usize) as u32)
                                    .active(active),
                            )
                            .key("room-row")
                            .on_press(move |s: &mut AppState| {
                                s.select_screen(Screen::Chats);
                                s.select_room(&room_id);
                            })
                        }
                    }
                },
            );
        root = root.child(list.child(list_rows));
    }

    // Signed-in footer.
    root = root.child(el().w_full().h(1.0).fill(t.border_subtle));
    let display_name = state
        .settings
        .state()
        .profile
        .as_ref()
        .map(|p| p.display_name.clone())
        .or_else(|| state.messaging.me().map(|u| u.display_name.clone()))
        .unwrap_or_else(|| "Alex Kim".into());
    let initials: String = display_name
        .split_whitespace()
        .filter_map(|w| w.chars().next())
        .take(2)
        .collect();
    let s = kit::Style::from_tokens(t);
    root = root.child(
        row()
            .key("sidebar-footer")
            .w_full()
            .h(58.0)
            .px(scale::SPACE_3)
            .gap(scale::SPACE_2)
            .items_center()
            .child(
                kit::user_row(
                    &s,
                    initials,
                    display_name,
                    "Online",
                    kit::Presence::Online,
                )
                .grow(1.0),
            )
            .child(
                icon_button(t, icons::SETTINGS, 26.0)
                    .key("open-settings")
                    .on_press(|s: &mut AppState| s.select_screen(Screen::Settings)),
            ),
    );
    root
}

use super::*;

pub(super) fn connection_presence(phase: ConnectionPhase) -> kit::Presence {
    match phase {
        ConnectionPhase::Online => kit::Presence::Online,
        ConnectionPhase::OnlineNoRealtime | ConnectionPhase::ConnectingRpc => kit::Presence::Away,
        ConnectionPhase::Reconnecting => kit::Presence::Away,
        ConnectionPhase::Offline => kit::Presence::Busy,
    }
}

pub(super) fn sidebar<S: MessagingHost>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let m = state.messaging();
    let mut root = col()
        .key("messaging-sidebar")
        .h_full()
        .fill(t.surface_1)
        .gap(scale::SPACE_2);
    root = if compact {
        root.w_full()
    } else {
        root.w(scale::SIDEBAR_WIDTH)
    };

    // Header: title + connection phase.
    let phase = m.connection;
    let s = Style::from_tokens(t).compact(compact);
    let mut header = row()
        .key("messaging-header")
        .w_full()
        .px(scale::SPACE_3)
        .pt(scale::SPACE_3)
        .gap(scale::SPACE_2)
        .items_center()
        .justify_between()
        .child(text("Messages").font(t.heading()).color(t.text_primary));
    header = header.child(
        row()
            .gap(4.0)
            .items_center()
            .child(kit::presence_dot(&s, connection_presence(phase), 8.0))
            .child(
                text(phase.label())
                    .font(t.section())
                    .color(t.text_secondary),
            ),
    );
    root = root.child(header);

    // Workspace switcher.
    if m.workspaces.is_empty() {
        let load = button(t, "Load workspaces", ButtonKind::Secondary)
            .key("workspaces-load")
            .on_press(dispatch::<S>(Action::ReloadWorkspaces));
        root = root.child(row().w_full().px(scale::SPACE_3).child(load));
    } else {
        let mut bar = row()
            .key("workspace-bar")
            .w_full()
            .px(scale::SPACE_3)
            .gap(scale::SPACE_1)
            .items_center()
            .scroll(ScrollSpec {
                stick_bottom: false,
            });
        for ws in &m.workspaces {
            let active = m.active_workspace_id.as_deref() == Some(ws.id.as_str());
            let label = if ws.initials.is_empty() {
                ws.name.clone()
            } else {
                format!("{} · {}", ws.initials, ws.name)
            };
            let action = Action::SelectWorkspace {
                workspace_id: Some(ws.id.clone()),
            };
            bar = bar.child(
                button(
                    t,
                    label,
                    if active {
                        ButtonKind::Primary
                    } else {
                        ButtonKind::Ghost
                    },
                )
                .key(format!("workspace-{}", ws.id))
                .h(28.0)
                .on_press(dispatch::<S>(action)),
            );
        }
        root = root.child(bar);
    }

    // Create room toggle + inline form.
    root = root.child(
        row()
            .w_full()
            .px(scale::SPACE_3)
            .justify_between()
            .items_center()
            .child(
                button(
                    t,
                    if m.show_create_room {
                        "Close"
                    } else {
                        "New room"
                    },
                    ButtonKind::Ghost,
                )
                .key("create-room-toggle")
                .on_press(dispatch::<S>(Action::ToggleCreateRoom)),
            ),
    );
    if m.show_create_room {
        root = root.child(create_room_form(state, t));
    }

    // Room list.
    let mut list = col()
        .key("room-list")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .px(scale::SPACE_2)
        .gap(2.0)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    let room_count = m.store.room_count();
    let mut direct_idx = Vec::new();
    let mut channel_idx = Vec::new();
    for index in 0..room_count {
        if let Some(room) = m.store.room_at(index) {
            if proto::RoomKind::try_from(room.kind) == Ok(proto::RoomKind::Direct) {
                direct_idx.push(index);
            } else {
                channel_idx.push(index);
            }
        }
    }

    if !m.rooms_loaded && room_count == 0 {
        if m.last_error.is_some() {
            list = list.child(
                col()
                    .key("rooms-status")
                    .padding(scale::SPACE_3)
                    .child(caption(t, "Could not load rooms.")),
            );
            list = list.child(
                row().px(scale::SPACE_3).child(
                    button(t, "Retry", ButtonKind::Secondary)
                        .key("rooms-retry")
                        .on_press(dispatch::<S>(Action::ReloadWorkspaces)),
                ),
            );
        } else {
            let mut loading = col()
                .key("rooms-status")
                .w_full()
                .gap(scale::SPACE_2)
                .padding(scale::SPACE_2);
            for _ in 0..4 {
                loading = loading.child(kit::skeleton_row(&s));
            }
            list = list.child(loading);
        }
    } else if room_count == 0 {
        list = list.child(
            col()
                .key("rooms-empty")
                .gap(scale::SPACE_2)
                .padding(scale::SPACE_4)
                .child(
                    text("No conversations yet")
                        .font(t.heading())
                        .color(t.text_primary),
                )
                .child(caption(
                    t,
                    "Create a channel or direct message to start chatting.",
                )),
        );
    } else {
        #[derive(Clone, Copy)]
        enum RoomSlot {
            DirectHeader,
            ChannelHeader,
            Room(usize),
        }
        let mut slots = Vec::with_capacity(room_count + 2);
        if !direct_idx.is_empty() {
            slots.push(RoomSlot::DirectHeader);
            slots.extend(direct_idx.iter().copied().map(RoomSlot::Room));
        }
        if !channel_idx.is_empty() {
            slots.push(RoomSlot::ChannelHeader);
            slots.extend(channel_idx.iter().copied().map(RoomSlot::Room));
        }
        let slots: Rc<[RoomSlot]> = slots.into();
        let slots_key = Rc::clone(&slots);
        let tokens = *t;
        let style = Style::from_tokens(t).compact(compact);
        list = list.child(
            col()
                .key("room-rows")
                .w_full()
                .growth(GrowthSpec::default())
                .virtual_keep_mounted_up_to(24)
                .virtual_rows_key_with(
                    slots.len(),
                    56.0,
                    move |s: &S, index, emit| match slots_key.get(index).copied() {
                        Some(RoomSlot::DirectHeader) => emit("room-section-direct"),
                        Some(RoomSlot::ChannelHeader) => emit("room-section-channels"),
                        Some(RoomSlot::Room(room_index)) => {
                            match s.messaging().store.room_at(room_index) {
                                Some(room) => stack_key("room-row-", &room.id, emit),
                                None => stack_index_key("room-missing-", index, emit),
                            }
                        }
                        None => stack_index_key("room-slot-", index, emit),
                    },
                    move |s: &S, index| match slots.get(index).copied() {
                        Some(RoomSlot::DirectHeader) => {
                            section_label(&tokens, "Direct messages").key("room-section-direct")
                        }
                        Some(RoomSlot::ChannelHeader) => {
                            section_label(&tokens, "Channels").key("room-section-channels")
                        }
                        Some(RoomSlot::Room(room_index)) => {
                            match s.messaging().store.room_at(room_index) {
                                Some(room) => room_row(s, &tokens, &style, room),
                                None => col().key("room-missing").w_full(),
                            }
                        }
                        None => col().key("room-slot-missing").w_full(),
                    },
                ),
        );
    }
    root = root.child(list);

    // Error / notice footer.
    if let Some(err) = &m.last_error {
        root = root.child(error_banner::<S>(t, "messaging-error", &err.message, true));
    } else if let Some(notice) = &m.notice {
        let s = Style::from_tokens(t);
        root = root.child(
            kit::toast(&s, Tone::Warning, notice.as_str(), None, false)
                .key("messaging-notice")
                .child(
                    button(t, "OK", ButtonKind::Ghost)
                        .key("notice-dismiss")
                        .on_press(dispatch::<S>(Action::ClearError)),
                ),
        );
    }
    root
}

pub(super) fn section_label(t: &ChatTokens, label: &'static str) -> El {
    text(label)
        .font(t.section())
        .color(t.text_tertiary)
        .px(scale::SPACE_2)
}

pub(super) fn room_row<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    s: &Style,
    room: &proto::Room,
) -> El {
    let m = state.messaging();
    let selected = m.is_selected(&room.id);
    let unread = m.unread_count(&room.id);
    let kind = proto::RoomKind::try_from(room.kind).unwrap_or(proto::RoomKind::Group);
    let title = if room.name.is_empty() {
        if kind == proto::RoomKind::Direct {
            "Direct message"
        } else {
            "Untitled"
        }
    } else {
        room.name.as_str()
    };
    let glyph = match kind {
        proto::RoomKind::Direct => icons::AT_SIGN,
        proto::RoomKind::Forum => icons::MESSAGE_SQUARE,
        proto::RoomKind::Document => icons::FILE_TEXT,
        _ => icons::HASH,
    };
    let mut row_el = kit::room_row(
        s,
        kit::RoomRow::new(title)
            .glyph(glyph)
            .unread(unread)
            .active(selected),
    )
    .key(format!("room-row-{}", room.id));
    let role = m.role_for(room, m.me_id());
    if matches!(role, proto::MemberRole::Owner | proto::MemberRole::Admin) {
        let label = if role == proto::MemberRole::Owner {
            "owner"
        } else {
            "admin"
        };
        row_el = row_el.child(badge(t, label, false));
    }
    let action = Action::SelectRoom {
        room_id: Some(room.id.clone()),
    };
    row_el.on_press(dispatch::<S>(action))
}

pub(super) fn create_room_form<S: MessagingHost>(state: &S, t: &ChatTokens) -> El {
    let m = state.messaging();
    let kind = m.create_kind;
    let is_direct = kind == proto::RoomKind::Direct;
    col()
        .key("create-room-form")
        .w_full()
        .px(scale::SPACE_3)
        .py(scale::SPACE_2)
        .gap(scale::SPACE_2)
        .fill(t.surface_0)
        .border(1.0, t.border_subtle)
        .radius(scale::RADIUS_MD)
        .child(
            row()
                .gap(scale::SPACE_1)
                .child(
                    button(
                        t,
                        "Channel",
                        if is_direct {
                            ButtonKind::Ghost
                        } else {
                            ButtonKind::Primary
                        },
                    )
                    .key("create-kind-group")
                    .on_press(dispatch::<S>(Action::SetCreateKind(proto::RoomKind::Group))),
                )
                .child(
                    button(
                        t,
                        "DM",
                        if is_direct {
                            ButtonKind::Primary
                        } else {
                            ButtonKind::Ghost
                        },
                    )
                    .key("create-kind-direct")
                    .on_press(dispatch::<S>(Action::SetCreateKind(
                        proto::RoomKind::Direct,
                    ))),
                ),
        )
        .child(
            text_input(&m.create_name, t.body())
                .key("create-room-name")
                .placeholder("Channel name", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .h(36.0)
                .padding(scale::SPACE_2)
                .radius(scale::RADIUS_MD)
                .fill(t.surface_inset)
                .border(1.0, t.border_subtle)
                .on_edit(|s: &mut S| &mut s.messaging_mut().create_name)
                .on_submit(|s: &mut S, _tx: &mut Tx| s.messaging_mut().submit_new_room()),
        )
        .child(
            text_input(&m.create_members, t.body())
                .key("create-room-members")
                .placeholder("Member ids (comma separated)", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .h(36.0)
                .padding(scale::SPACE_2)
                .radius(scale::RADIUS_MD)
                .fill(t.surface_inset)
                .border(1.0, t.border_subtle)
                .on_edit(|s: &mut S| &mut s.messaging_mut().create_members)
                .on_submit(|s: &mut S, _tx: &mut Tx| s.messaging_mut().submit_new_room()),
        )
        .child(
            row()
                .w_full()
                .justify_between()
                .items_center()
                .child(caption(
                    t,
                    if is_direct {
                        "Exactly one other member id"
                    } else {
                        "Optional members for channels"
                    },
                ))
                .child(
                    button(t, "Create", ButtonKind::Primary)
                        .key("create-room-submit")
                        .on_press(dispatch::<S>(Action::CreateRoomFromPanel)),
                ),
        )
}

use super::*;

pub(super) fn chat_pane<S: MessagingHost>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let m = state.messaging();
    let Some(room_id) = m.selected_room_id.as_deref() else {
        return col()
            .key("chat-empty")
            .w_full()
            .h_full()
            .fill(t.surface_0)
            .child(empty_state(
                t,
                "Pick a conversation",
                "Choose a channel or direct message from the list, or create a new one.",
            ));
    };
    let Some(room) = m.store.room(room_id) else {
        return col()
            .key("chat-missing-room")
            .w_full()
            .h_full()
            .fill(t.surface_0)
            .child(empty_state(
                t,
                "Room unavailable",
                "This conversation was removed or is no longer shared with you.",
            ));
    };
    let history = m.history(room_id);
    let mut root = col()
        .key("chat-screen")
        .w_full()
        .h_full()
        .grow(1.0)
        .min_w(0.0);

    root = root.child(room_header(state, t, room, compact));

    if m.connection != ConnectionPhase::Online {
        root = root.child(reconnect_banner(t, m.connection));
    }
    if let Some(err) = &m.last_error {
        root = root.child(error_banner::<S>(t, "chat-error", &err.message, true));
    }

    let pinned: Vec<&proto::Message> = m
        .store
        .messages(room_id)
        .into_iter()
        .filter(|msg| msg.pinned && msg.deleted_at.is_none())
        .collect();
    if !pinned.is_empty() {
        root = root.child(pinned_bar(state, t, &pinned));
    }

    root = root.child(transcript(state, t, room, &history, compact));

    let typing = m.typing_users(room_id);
    if !typing.is_empty() {
        let mut label = String::new();
        for (i, uid) in typing.iter().enumerate() {
            if i > 0 {
                label.push_str(", ");
            }
            label.push_str(&m.user_label(uid));
        }
        label.push_str(if typing.len() == 1 {
            " is typing…"
        } else {
            " are typing…"
        });
        let typing_label = label;
        let s = Style::from_tokens(t).compact(compact);
        root = root.child(
            row()
                .key("typing-indicator")
                .w_full()
                .px(scale::SPACE_4)
                .py(scale::SPACE_1)
                .child(kit::typing_indicator(&s, typing_label)),
        );
    }

    root = root.child(composer(state, t, room, compact));
    root
}

pub(super) fn room_header<S: MessagingHost>(
    _state: &S,
    t: &ChatTokens,
    room: &proto::Room,
    compact: bool,
) -> El {
    let kind = proto::RoomKind::try_from(room.kind).unwrap_or(proto::RoomKind::Group);
    let title = if room.name.is_empty() {
        if kind == proto::RoomKind::Direct {
            "Direct message".to_owned()
        } else {
            "Untitled room".to_owned()
        }
    } else {
        room.name.clone()
    };
    let icon = match kind {
        proto::RoomKind::Direct => icons::AT_SIGN,
        proto::RoomKind::Forum => icons::MESSAGE_SQUARE,
        proto::RoomKind::Document => icons::FILE_TEXT,
        _ => icons::HASH,
    };
    let s = Style::from_tokens(t).compact(compact);
    let mut actions = Vec::new();
    let mut leading = None;
    if compact {
        let back = kit::IconButton::new(icons::MENU, "Open navigation")
            .size(36.0)
            .build(&s)
            .key("chat-back");
        leading = Some(
            Tooltip::label("Back to rooms")
                .side(TooltipSide::Bottom)
                .attach(back)
                .on_press(dispatch::<S>(Action::SelectRoom { room_id: None })),
        );
    } else {
        let search = kit::IconButton::new(icons::SEARCH, "Search messages")
            .size(32.0)
            .build(&s)
            .key("room-search");
        actions.push(
            Tooltip::label("Search messages")
                .side(TooltipSide::Bottom)
                .shortcut("⌘K")
                .attach(search),
        );
        let more = kit::IconButton::new(icons::MORE_HORIZONTAL, "More actions")
            .size(32.0)
            .build(&s)
            .key("room-more");
        actions.push(
            Tooltip::label("More actions")
                .side(TooltipSide::Bottom)
                .attach(more),
        );
        actions.push(
            KitButton::new("Leave")
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .build(&s)
                .key("room-leave")
                .on_press(dispatch::<S>(Action::LeaveRoom {
                    room_id: room.id.clone(),
                })),
        );
    }
    if compact {
        let more = kit::IconButton::new(icons::MORE_HORIZONTAL, "More actions")
            .size(36.0)
            .build(&s)
            .key("room-more");
        actions.push(
            Tooltip::label("More actions")
                .side(TooltipSide::Bottom)
                .attach(more),
        );
    }
    kit::chat_header(
        &s,
        icon,
        title,
        if compact {
            None
        } else {
            Some(room.topic.as_str())
        },
        leading,
        actions,
    )
}

pub(super) fn reconnect_banner(t: &ChatTokens, phase: ConnectionPhase) -> El {
    let (title, detail) = match phase {
        ConnectionPhase::Reconnecting => (
            "Reconnecting…",
            "Live updates paused. Messages you send stay queued until the server confirms.",
        ),
        ConnectionPhase::ConnectingRpc => ("Connecting…", "Reaching the chat backend."),
        ConnectionPhase::OnlineNoRealtime => (
            "Live updates offline",
            "History still loads over RPC; realtime will resume automatically.",
        ),
        ConnectionPhase::Offline => (
            "Offline",
            "Realtime is disconnected. Retry or keep reading cached history.",
        ),
        ConnectionPhase::Online => return el(),
    };
    let s = Style::from_tokens(t);
    kit::toast(&s, Tone::Warning, title, Some(detail), false).key("reconnect-banner")
}

pub(super) fn error_banner<S: MessagingHost>(
    t: &ChatTokens,
    key: &'static str,
    message: &str,
    dismissible: bool,
) -> El {
    let s = Style::from_tokens(t);
    let mut banner = kit::toast(&s, Tone::Danger, "Error", Some(message), false).key(key);
    if dismissible {
        banner = banner.child(
            button(t, "Dismiss", ButtonKind::Ghost)
                .key(format!("{key}-dismiss"))
                .on_press(dispatch::<S>(Action::ClearError)),
        );
    }
    banner
}

pub(super) fn pinned_bar<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    pinned: &[&proto::Message],
) -> El {
    let m = state.messaging();
    let mut bar = row()
        .key("pinned-bar")
        .w_full()
        .px(scale::SPACE_4)
        .py(scale::SPACE_2)
        .gap(scale::SPACE_2)
        .items_center()
        .fill(t.surface_1)
        .border(1.0, t.border_subtle)
        .child(badge(t, "Pinned", true));
    for msg in pinned.iter().take(2) {
        let snippet = markdown::markdown_to_plain(&msg.text);
        let snippet: String = if snippet.chars().count() > 60 {
            format!("{}…", snippet.chars().take(60).collect::<String>())
        } else {
            snippet
        };
        let label = format!(
            "{}: {}",
            m.user_label(&msg.sender_id),
            if snippet.is_empty() {
                match msg.attachments.first() {
                    Some(att) => att.filename.clone(),
                    None => "attachment".into(),
                }
            } else {
                snippet
            }
        );
        bar = bar.child(
            text(label)
                .font(t.section())
                .color(t.text_secondary)
                .truncate(),
        );
    }
    bar
}

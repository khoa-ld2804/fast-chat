use super::*;

pub(super) fn transcript<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    room: &proto::Room,
    history: &HistoryState,
    compact: bool,
) -> El {
    let m = state.messaging();
    let mut list = col()
        .key("message-list")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .pb(8.0)
        .gap(0.0)
        .scroll(ScrollSpec::stick_bottom());

    let message_count = m.store.message_count(&room.id);
    if history.loading_initial && message_count == 0 {
        let s = Style::from_tokens(t);
        let mut loading = col()
            .key("history-loading")
            .w_full()
            .gap(scale::SPACE_2)
            .padding(scale::SPACE_4);
        for _ in 0..4 {
            loading = loading.child(kit::skeleton_row(&s));
        }
        return list.child(loading);
    }
    if let Some(err) = &history.error {
        if message_count == 0 {
            return list.child(
                col()
                    .key("history-error")
                    .w_full()
                    .gap(scale::SPACE_2)
                    .items_center()
                    .padding(scale::SPACE_4)
                    .child(
                        text(format!("Could not load messages: {}", err.message))
                            .font(t.body())
                            .color(t.danger),
                    )
                    .child(
                        button(t, "Retry", ButtonKind::Secondary)
                            .key("history-retry")
                            .on_press(dispatch::<S>(Action::LoadRoomRequested {
                                room_id: room.id.clone(),
                            })),
                    ),
            );
        }
    }
    if history.stale_gap {
        list = list.child(
            row().key("history-gap").w_full().justify_center().child(
                button(t, "Sync missed messages", ButtonKind::Secondary)
                    .key("history-sync")
                    .on_press(dispatch::<S>(Action::CatchUpRequested {
                        room_id: room.id.clone(),
                    })),
            ),
        );
    }
    if history.has_more {
        let label = if history.loading_older {
            "Loading older messages…"
        } else {
            "Load older messages"
        };
        let btn = button(t, label, ButtonKind::Ghost)
            .key("load-older")
            .disabled(history.loading_older);
        list = list.child(
            row()
                .w_full()
                .justify_center()
                .child(btn.on_press(dispatch::<S>(Action::LoadOlderRequested {
                    room_id: room.id.clone(),
                }))),
        );
    }
    if message_count == 0 && !history.loading_initial && history.error.is_none() {
        list = list.child(
            col()
                .key("messages-empty")
                .w_full()
                .gap(scale::SPACE_2)
                .padding(scale::SPACE_6)
                .items_center()
                .child(
                    text("No messages yet")
                        .font(t.heading())
                        .color(t.text_primary),
                )
                .child(caption(
                    t,
                    "Say hello or drop a file onto the composer to get started.",
                )),
        );
    }

    let pending_count = m.store.pending_count_for_room(&room.id);
    let row_count = message_count + pending_count;
    let room_id: Rc<str> = Rc::from(room.id.as_str());
    let tokens = *t;
    // Keep normal room transcripts as real children so Rune's stick-bottom and
    // touch scrolling measure actual bubble heights; very large histories stay
    // virtualized to bound scene nodes.
    const VIRTUALIZE_ABOVE: usize = 40;
    if row_count <= VIRTUALIZE_ABOVE {
        let mut rows = col()
            .key("messages")
            .w_full()
            .gap(0.0)
            .growth(GrowthSpec::default());
        for index in 0..row_count {
            rows = rows.child(transcript_row(state, &tokens, &room_id, index, compact));
        }
        return list.child(rows);
    }
    let row_room = Rc::clone(&room_id);
    let build_room = Rc::clone(&room_id);
    let rows = col()
        .key("messages")
        .w_full()
        .gap(0.0)
        .growth(GrowthSpec::default())
        .virtual_keep_mounted_up_to(24)
        .virtual_rows_key_with(
            row_count,
            144.0,
            move |s: &S, index, emit| {
                let count = s.messaging().store.message_count(&row_room);
                if index < count {
                    match s.messaging().store.message_at(&row_room, index) {
                        Some(message) => stack_key("message-", &message.id, emit),
                        None => stack_index_key("message-missing-", index, emit),
                    }
                } else {
                    match s
                        .messaging()
                        .store
                        .pending_for_room_at(&row_room, index - count)
                    {
                        Some(pending) => stack_key("pending-", &pending.client_message_id, emit),
                        None => stack_index_key("pending-missing-", index, emit),
                    }
                }
            },
            move |s: &S, index| transcript_row(s, &tokens, &build_room, index, compact),
        );
    list.child(rows)
}

fn transcript_row<S: MessagingHost>(
    state: &S,
    tokens: &ChatTokens,
    room_id: &str,
    index: usize,
    compact: bool,
) -> El {
    let m = state.messaging();
    let count = m.store.message_count(room_id);
    if index < count {
        if let (Some(room), Some(message)) =
            (m.store.room(room_id), m.store.message_at(room_id, index))
        {
            let current_day = message
                .created_at
                .as_ref()
                .map(|ts| ts.seconds.div_euclid(86_400));
            let previous_day = if index == 0 {
                None
            } else {
                m.store
                    .message_at(room_id, index - 1)
                    .and_then(|prev| prev.created_at.as_ref())
                    .map(|ts| ts.seconds.div_euclid(86_400))
            };
            let bubble = message_bubble(state, tokens, room, message, compact);
            if current_day.is_some() && current_day != previous_day {
                let style = Style::from_tokens(tokens).compact(compact);
                let label = format_day_label(
                    message
                        .created_at
                        .as_ref()
                        .map(|ts| ts.seconds)
                        .unwrap_or(0),
                );
                return col()
                    .key(format!("message-row-{}", message.id))
                    .w_full()
                    .gap(0.0)
                    .child(
                        kit::day_divider(&style, label).key(format!("day-divider-{}", message.id)),
                    )
                    .child(bubble);
            }
            return bubble;
        }
    } else if let Some(pending) = m.store.pending_for_room_at(room_id, index - count) {
        return pending_bubble(state, tokens, pending, compact);
    }
    col().key("message-stale").w_full()
}

/// Copy a prefix + id into a stack buffer and emit it as a virtual row key.
pub(super) fn stack_key(prefix: &str, id: &str, emit: &mut dyn FnMut(&str)) {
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

pub(super) fn stack_index_key(prefix: &str, index: usize, emit: &mut dyn FnMut(&str)) {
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

pub(super) fn message_bubble<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    room: &proto::Room,
    message: &proto::Message,
    compact: bool,
) -> El {
    let m = state.messaging();
    let s = Style::from_tokens(t).compact(compact);
    let mine = message.sender_id == m.me_id();
    let deleted = message.deleted_at.is_some();
    let bubble_fg = if mine {
        t.bubble_mine_fg
    } else {
        t.bubble_other_fg
    };
    let sender = m.user_label(&message.sender_id);
    let initial: String = sender
        .split_whitespace()
        .filter_map(|word| word.chars().next())
        .take(2)
        .map(|c| c.to_uppercase().collect::<String>())
        .collect();
    let initial = if initial.is_empty() {
        "?".to_owned()
    } else {
        initial
    };
    let time = message
        .created_at
        .as_ref()
        .map(|created| format_time(created.seconds))
        .unwrap_or_default();
    let reply = if let Some(reply_id) =
        Some(message.reply_to_message_id.as_str()).filter(|s| !s.is_empty())
    {
        let (author, snippet) = match m.store.message(&room.id, reply_id) {
            Some(parent) => {
                let plain = markdown::markdown_to_plain(&parent.text);
                let snippet: String = if plain.chars().count() > 80 {
                    format!("{}…", plain.chars().take(80).collect::<String>())
                } else if plain.is_empty() {
                    parent
                        .attachments
                        .first()
                        .map(|a| a.filename.clone())
                        .unwrap_or_else(|| "attachment".into())
                } else {
                    plain
                };
                (m.user_label(&parent.sender_id), snippet)
            }
            None => (
                "Unknown message".to_owned(),
                "Original message not loaded".into(),
            ),
        };
        Some(kit::ReplyPreview::new(author, snippet).keyed(format!("reply-quote-{}", message.id)))
    } else {
        None
    };

    let mut rich_body = col().gap(scale::SPACE_1).w_full();
    if !deleted {
        if !message.text.is_empty() {
            rich_body = rich_body.child(markdown::render(&message.text, t, bubble_fg));
        }
        for attachment in &message.attachments {
            rich_body = rich_body.child(attachment_card(state, t, attachment, mine));
        }
    }
    let mut below = if mine {
        col().gap(2.0).items_end()
    } else {
        col().gap(2.0).items_start()
    };

    // Reactions (existing + quick adders).
    if !deleted {
        let mut reactions = row().gap(scale::SPACE_1).items_center();
        for reaction in &message.reactions {
            if reaction.count == 0 {
                continue;
            }
            let emoji = reaction.emoji.clone();
            let message_id = message.id.clone();
            let label = if reaction.mine {
                format!("{} {} (you)", reaction.emoji, reaction.count)
            } else {
                format!("{} {}", reaction.emoji, reaction.count)
            };
            reactions = reactions.child(
                button(t, label, ButtonKind::Secondary)
                    .key(format!("reaction-{}-{}", message.id, reaction.emoji))
                    .h(24.0)
                    .px(7.0)
                    .radius(if t.handdrawn { 7.0 } else { 5.0 })
                    .fill(if reaction.mine {
                        t.accent_soft
                    } else {
                        t.surface_1
                    })
                    .hover(t.surface_2)
                    .border(
                        1.0,
                        if reaction.mine {
                            t.accent_border
                        } else {
                            t.border_subtle
                        },
                    )
                    .on_press(dispatch::<S>(Action::ToggleReaction {
                        message_id: message_id.clone(),
                        emoji,
                    })),
            );
        }
        for quick in ["👍", "❤️", "🎉"] {
            let existing = message
                .reactions
                .iter()
                .any(|r| r.emoji == quick && r.count > 0);
            if existing {
                continue;
            }
            reactions = reactions.child(
                button(t, quick, ButtonKind::Secondary)
                    .key(format!("react-{}-{}", message.id, quick))
                    .h(24.0)
                    .px(6.0)
                    .radius(if t.handdrawn { 7.0 } else { 5.0 })
                    .fill(t.surface_1)
                    .hover(t.surface_2)
                    .border(1.0, t.border_subtle)
                    .on_press(dispatch::<S>(Action::ToggleReaction {
                        message_id: message.id.clone(),
                        emoji: quick.to_owned(),
                    })),
            );
        }
        below = below.child(reactions);
    }

    // Actions: revealed on hover/focus like the web row actions, keyboard reachable.
    if !deleted {
        let mut actions = row().gap(scale::SPACE_1).items_center();
        actions = actions.child(
            button(t, "Reply", ButtonKind::Ghost)
                .key(format!("reply-{}", message.id))
                .h(24.0)
                .px(6.0)
                .on_press(dispatch::<S>(Action::SetReply {
                    message_id: Some(message.id.clone()),
                })),
        );
        actions = actions.child(
            button(
                t,
                if message.pinned { "Unpin" } else { "Pin" },
                ButtonKind::Ghost,
            )
            .key(format!("pin-{}", message.id))
            .h(24.0)
            .px(6.0)
            .on_press(dispatch::<S>(Action::TogglePin {
                message_id: message.id.clone(),
            })),
        );
        if mine && proto::MessageKind::try_from(message.kind) != Ok(proto::MessageKind::System) {
            actions = actions.child(
                button(t, "Edit", ButtonKind::Ghost)
                    .key(format!("edit-{}", message.id))
                    .h(24.0)
                    .px(6.0)
                    .on_press(dispatch::<S>(Action::StartEdit {
                        message_id: message.id.clone(),
                    })),
            );
        }
        if m.can_moderate_message(room, message) {
            actions = actions.child(
                button(t, "Delete", ButtonKind::Ghost)
                    .key(format!("delete-{}", message.id))
                    .h(24.0)
                    .px(6.0)
                    .on_press(dispatch::<S>(Action::DeleteMessage {
                        message_id: message.id.clone(),
                    })),
            );
        }
        below = below.child(actions.group_opacity(0.0, 1.0));
    }

    let mut bubble = kit::MessageBubble::new(sender, initial, time, "")
        .own(mine)
        .compact(mine)
        .pinned(message.pinned && !deleted)
        .edited(message.edited_at.is_some() && !deleted)
        .status(if deleted {
            kit::MessageStatus::Deleted
        } else {
            kit::MessageStatus::Sent
        })
        .content(rich_body);
    if let Some(reply) = reply {
        bubble = bubble.reply_preview(reply);
    }
    if !deleted {
        bubble = bubble.below(below);
    }
    let bubble = bubble
        .build(&s)
        .key(format!("message-bubble-{}", message.id));
    let outer = row()
        .key(format!("message-{}", message.id))
        .w_full()
        .px(if compact { 12.0 } else { 16.0 })
        .pt(10.0)
        .gap(10.0)
        .items_start()
        .hover_group();
    if mine {
        outer.justify_end().child(bubble)
    } else {
        outer.child(bubble)
    }
}

use super::helpers::*;

#[test]
fn outbox_send_retry_ack_and_error_paths() {
    let mut state = ready_state("");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    let _ = state.take_effects();
    state.dispatch(Action::HistoryLoaded {
        room_id: "r1".into(),
        messages: vec![message("m5", "r1", 5, "u-a", "five")],
        has_more: false,
        initial: true,
    });
    let _ = state.take_effects();
    state.composer = rune::TextEdit::new("  hello **world**  ");
    state.dispatch(Action::SendMessage {
        text: state.composer.text.clone(),
    });
    let effects = state.take_effects();
    let pending = match effects.as_slice() {
        [Effect::Send { pending, kind }] => {
            assert_eq!(*kind, proto::MessageKind::Text);
            // Contract: message text is never mutated (no trim/NFC).
            assert_eq!(pending.text, "  hello **world**  ");
            pending.clone()
        }
        other => panic!("unexpected effects {other:?}"),
    };
    assert_eq!(state.store.pending_for_room("r1").len(), 1);
    assert!(state.composer.text.is_empty());
    assert!(state.is_sending(&pending.client_message_id));

    // Failure keeps pending, increments attempts, exposes retry.
    state.dispatch(Action::MessageFailed {
        client_message_id: pending.client_message_id.clone(),
        error: MessagingError::new("unavailable", "down", true),
    });
    assert!(!state.is_sending(&pending.client_message_id));
    assert_eq!(state.store.pending_for_room("r1")[0].attempts, 1);
    assert!(state.send_error(&pending.client_message_id).is_some());
    state.dispatch(Action::RetryPending {
        client_message_id: pending.client_message_id.clone(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::Send { pending: retried, .. }] if retried.client_message_id == pending.client_message_id
    ));

    // Ack confirms pending and clears sending state.
    let mut acked = message("m6", "r1", 6, "u-me", "hello **world**");
    acked.client_message_id = pending.client_message_id.clone();
    state.dispatch(Action::PendingAcked {
        client_message_id: pending.client_message_id.clone(),
        message: acked,
    });
    assert!(state.store.pending_for_room("r1").is_empty());
    assert!(state.store.message("r1", "m6").is_some());
    assert!(!state.is_sending(&pending.client_message_id));
    let _ = state.take_effects(); // PendingAcked queues MarkRead for seq 6.

    // Empty / too long / control chars validated client-side.
    state.dispatch(Action::SendMessage { text: "   ".into() });
    assert_eq!(state.last_error.as_ref().unwrap().code, "text_empty");
    assert!(state.take_effects().is_empty());
    state.dispatch(Action::SendMessage {
        text: "x".repeat(crate::limits::MAX_MESSAGE_TEXT_BYTES + 1),
    });
    assert_eq!(state.last_error.as_ref().unwrap().code, "text_too_long");
    state.dispatch(Action::SendMessage {
        text: "bad\u{0}text".into(),
    });
    assert_eq!(state.last_error.as_ref().unwrap().code, "text_invalid");
}

#[test]
fn reply_pin_edit_delete_reaction_read_and_presence() {
    let mut state = ready_state("");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    let _ = state.take_effects();
    state.dispatch(Action::HistoryLoaded {
        room_id: "r1".into(),
        messages: vec![
            message("m1", "r1", 1, "u-a", "from a"),
            message("m2", "r1", 2, "u-me", "from me"),
        ],
        has_more: false,
        initial: true,
    });
    let _ = state.take_effects();

    // Reply is attached to the next send request.
    state.dispatch(Action::SetReply {
        message_id: Some("m1".into()),
    });
    assert_eq!(state.reply_message().unwrap().id, "m1");
    state.dispatch(Action::SendMessage {
        text: "reply".into(),
    });
    let effects = state.take_effects();
    assert!(matches!(
        effects.as_slice(),
        [Effect::Send { pending, .. }] if pending.reply_to_message_id == "m1"
    ));
    assert!(state.reply_to.is_none());

    // Edit own message: unchanged is a no-op, changed emits Edit, invalid rejects.
    state.dispatch(Action::StartEdit {
        message_id: "m1".into(),
    });
    assert_eq!(state.last_error.as_ref().unwrap().code, "not_allowed");
    state.last_error = None;
    state.dispatch(Action::StartEdit {
        message_id: "m2".into(),
    });
    assert_eq!(state.edit_target.as_deref(), Some("m2"));
    state.dispatch(Action::SubmitEdit {
        text: "from me".into(),
    });
    assert!(state.take_effects().is_empty());
    assert!(state.edit_target.is_none(), "no-op edit closes editor");
    state.dispatch(Action::StartEdit {
        message_id: "m2".into(),
    });
    state.dispatch(Action::SubmitEdit { text: "  ".into() });
    assert_eq!(state.last_error.as_ref().unwrap().code, "text_empty");
    // Raw text (indentation/newlines) is preserved; only exact raw equality
    // counts as a no-op edit.
    state.dispatch(Action::SubmitEdit {
        text: "  from me\n".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::Edit { message_id, text }] if message_id == "m2" && text == "  from me\n"
    ));
    state.dispatch(Action::SubmitEdit {
        text: "edited".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::Edit { message_id, text }] if message_id == "m2" && text == "edited"
    ));
    let mut edited = message("m2", "r1", 2, "u-me", "edited");
    edited.edited_at = ts(5_000);
    state.dispatch(Action::MessageUpserted(edited));
    assert!(state.edit_target.is_none());
    assert_eq!(state.store.message("r1", "m2").unwrap().text, "edited");

    // Reaction emoji validation + effect.
    state.dispatch(Action::ToggleReaction {
        message_id: "m1".into(),
        emoji: "  ".into(),
    });
    assert_eq!(state.last_error.as_ref().unwrap().code, "invalid_emoji");
    state.dispatch(Action::ToggleReaction {
        message_id: "m1".into(),
        emoji: "👍".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::ToggleReaction { emoji, .. }] if emoji == "👍"
    ));
    let mut reacted = message("m1", "r1", 1, "u-a", "from a");
    reacted.reactions = vec![proto::MessageReaction {
        emoji: "👍".into(),
        count: 1,
        mine: true,
    }];
    state.dispatch(Action::MessageUpserted(reacted));
    assert_eq!(
        state.store.message("r1", "m1").unwrap().reactions[0].count,
        1
    );

    // Pin toggles desired state.
    state.dispatch(Action::TogglePin {
        message_id: "m1".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::Pin { pinned: true, .. }]
    ));
    let mut pinned = message("m1", "r1", 1, "u-a", "from a");
    pinned.pinned = true;
    state.dispatch(Action::MessageUpserted(pinned));
    state.dispatch(Action::TogglePin {
        message_id: "m1".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::Pin { pinned: false, .. }]
    ));

    // Delete permission: other's message is editable by owner (me) since owner can moderate.
    state.dispatch(Action::DeleteMessage {
        message_id: "m1".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::Delete { .. }]
    ));

    // Typing activity is throttled and expires on Tick.
    state.now_ms = 10_000;
    state.dispatch(Action::TypingActivity { room_id: None });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::SendTyping { typing: true, .. }]
    ));
    state.now_ms = 11_000;
    state.dispatch(Action::TypingActivity { room_id: None });
    assert!(state.take_effects().is_empty());
    state.now_ms = 10_000 + crate::limits::TYPING_SEND_INTERVAL_MS + 1;
    state.dispatch(Action::Tick {
        now_ms: state.now_ms,
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::SendTyping { typing: false, .. }]
    ));

    // Remote typing + presence events flow into ChatStore.
    let typing = proto::TypingEvent {
        room_id: "r1".into(),
        user_id: "u-a".into(),
        typing: true,
        sent_at_ms: 4_000,
    };
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Typing(typing)));
    state.now_ms = 5_000;
    assert_eq!(state.typing_users("r1"), vec!["u-a".to_owned()]);
    state.now_ms = 5_000 + TYPING_TTL_MS + 1;
    assert!(state.typing_users("r1").is_empty());
    state.dispatch(Action::PresenceLoaded {
        room_id: "r1".into(),
        user_ids: vec!["u-a".into()],
        updated_at_ms: 1,
    });
    assert!(state.is_online("r1", "u-a"));
}

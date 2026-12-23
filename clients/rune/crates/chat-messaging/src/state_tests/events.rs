use super::helpers::*;

#[test]
fn viewer_neutral_live_broadcast_preserves_own_reaction_flag() {
    let mut state = ready_state("");
    let base = message("m1", "r1", 1, "u-a", "from a");
    state.dispatch(Action::MessageUpserted(base));
    let _ = state.take_effects();

    // Own reaction confirmed by mutation RPC (viewer-specific mine=true).
    let mut reacted = message("m1", "r1", 1, "u-a", "from a");
    reacted.reactions = vec![proto::MessageReaction {
        emoji: "👍".into(),
        count: 1,
        mine: true,
    }];
    state.dispatch(Action::MessageUpserted(reacted));
    let _ = state.take_effects();
    assert!(state.store.message("r1", "m1").unwrap().reactions[0].mine);

    // Realtime broadcast snapshot is viewer-neutral (mine=false) and adds
    // another user's count; it must not clobber the local mine flag.
    let mut broadcast = message("m1", "r1", 1, "u-a", "from a");
    broadcast.reactions = vec![proto::MessageReaction {
        emoji: "👍".into(),
        count: 2,
        mine: false,
    }];
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Room(room_event(
        "r1",
        2,
        proto::room_event::Payload::Message(broadcast),
    ))));
    let cached = state.store.message("r1", "m1").unwrap();
    let reaction = cached.reactions.iter().find(|r| r.emoji == "👍").unwrap();
    assert_eq!(reaction.count, 2);
    assert!(
        reaction.mine,
        "mine=false broadcast must preserve own reaction"
    );
}

#[test]
fn realtime_updates_status_events_and_gap() {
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

    state.apply_realtime_update(RealtimeUpdate::Status(RealtimeStatus::Reconnecting));
    assert_eq!(state.connection, ConnectionPhase::Reconnecting);
    state.apply_realtime_update(RealtimeUpdate::Connected {
        client_id: "c1".into(),
        ping_interval_s: 25,
        expires: false,
        ttl_s: 0,
    });
    assert_eq!(state.connection, ConnectionPhase::Online);

    // Durable event with own client_message_id removes pending send.
    let client_id = uuid::Uuid::new_v4().to_string();
    state.store.queue_pending(PendingSend {
        client_message_id: client_id.clone(),
        room_id: "r1".into(),
        text: "hello".into(),
        reply_to_message_id: String::new(),
        attachment_ids: vec![],
        attempts: 0,
        last_error: None,
    });
    state.sending.insert(client_id.clone());
    let mut live = message("m6", "r1", 6, "u-me", "hello");
    live.client_message_id = client_id.clone();
    state.apply_realtime_update(RealtimeUpdate::Publication {
        channel: "room:r1".into(),
        event: RealtimeEvent::Room(room_event(
            "r1",
            6,
            proto::room_event::Payload::Message(live),
        )),
    });
    assert!(state.store.pending_for_room("r1").is_empty());
    assert!(!state.is_sending(&client_id));

    // Duplicate seq ignored.
    state.apply_realtime_update(RealtimeUpdate::Publication {
        channel: "room:r1".into(),
        event: RealtimeEvent::Room(room_event(
            "r1",
            6,
            proto::room_event::Payload::Message(message("m6", "r1", 6, "u-me", "hello")),
        )),
    });
    assert!(
        state
            .take_effects()
            .iter()
            .all(|e| !matches!(e, Effect::CatchUp { .. }))
    );

    // Deleted event tombstones and consumes a seq.
    state.apply_realtime_update(RealtimeUpdate::Publication {
        channel: "room:r1".into(),
        event: RealtimeEvent::Room(room_event(
            "r1",
            7,
            proto::room_event::Payload::Deleted(proto::DeletedMessage {
                message_id: "m5".into(),
                deleted_by: "u-a".into(),
                deleted_at_ms: 7_000,
            }),
        )),
    });
    assert!(
        state
            .store
            .message("r1", "m5")
            .unwrap()
            .deleted_at
            .is_some()
    );
    assert_eq!(state.store.last_seq("r1"), 7);

    // Subscription triggers catch-up + presence refresh.
    state.apply_realtime_update(RealtimeUpdate::Subscribed {
        channel: "room:r1".into(),
        recovered: false,
        epoch: "e".into(),
        offset: 0,
    });
    let effects = state.take_effects();
    assert!(effects.iter().any(|e| matches!(e, Effect::CatchUp { .. })));
    assert!(
        effects
            .iter()
            .any(|e| matches!(e, Effect::GetPresence { .. }))
    );

    // UserEvent read state updates store.
    let read = proto::UserEvent {
        version: 1,
        r#type: proto::UserEventType::ReadStateUpdated as i32,
        sent_at_ms: 0,
        payload: Some(proto::user_event::Payload::ReadState(proto::ReadState {
            room_id: "r1".into(),
            user_id: "u-me".into(),
            last_read_seq: 7,
            updated_at: None,
        })),
    };
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::User(read)));
    assert_eq!(state.store.last_read_seq("r1"), 7);
    assert_eq!(state.unread_count("r1"), 0);

    // Disconnected without reconnect => offline; Error records last_error.
    state.apply_realtime_update(RealtimeUpdate::Disconnected {
        code: Some(3500),
        reason: "terminal".into(),
        will_reconnect: false,
    });
    assert_eq!(state.connection, ConnectionPhase::Offline);
}

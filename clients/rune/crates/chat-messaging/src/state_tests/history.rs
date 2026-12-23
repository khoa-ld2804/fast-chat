use super::helpers::*;

#[test]
fn lazy_history_pagination_and_catch_up() {
    let mut state = ready_state("");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    // Selecting a room queues LoadRoom/GetPresence/MarkRead(room.last_seq).
    let effects = state.take_effects();
    assert!(
        effects
            .iter()
            .any(|e| matches!(e, Effect::MarkRead { up_to_seq: 5, .. }))
    );
    state.dispatch(Action::HistoryLoaded {
        room_id: "r1".into(),
        messages: vec![
            message("m4", "r1", 4, "u-a", "four"),
            message("m5", "r1", 5, "u-a", "five"),
        ],
        has_more: true,
        initial: true,
    });
    assert!(state.store.message("r1", "m4").is_some());
    assert!(state.history("r1").has_more);
    // MarkRead was already queued for seq 5, so history load adds no duplicate.
    assert!(state.take_effects().is_empty());
    state.dispatch(Action::ReadState(proto::ReadState {
        room_id: "r1".into(),
        user_id: "u-me".into(),
        last_read_seq: 5,
        updated_at: None,
    }));

    // Older page requests before_seq = oldest loaded.
    state.dispatch(Action::LoadOlderRequested {
        room_id: "r1".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::LoadOlder { room_id, before_seq: 4 }] if room_id == "r1"
    ));
    state.dispatch(Action::HistoryLoaded {
        room_id: "r1".into(),
        messages: vec![
            message("m2", "r1", 2, "u-a", "two"),
            message("m3", "r1", 3, "u-a", "three"),
        ],
        has_more: true,
        initial: false,
    });
    // Existing messages preserved, older prepended in seq order.
    let seqs: Vec<i64> = state
        .store
        .messages("r1")
        .iter()
        .map(|m| m.room_seq)
        .collect();
    assert_eq!(seqs, vec![2, 3, 4, 5]);
    state.dispatch(Action::LoadOlderRequested {
        room_id: "r1".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::LoadOlder { before_seq: 2, .. }]
    ));

    // Live gap event triggers CatchUp instead of out-of-order apply.
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Room(room_event(
        "r1",
        8,
        proto::room_event::Payload::Message(message("m8", "r1", 8, "u-b", "eight")),
    ))));
    assert!(state.store.message("r1", "m8").is_none());
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::CatchUp { room_id }] if room_id == "r1"
    ));
    // Catch-up fills 6..8 then applies live 9 in order.
    state.dispatch(Action::CatchUpLoaded {
        room_id: "r1".into(),
        messages: vec![
            message("m6", "r1", 6, "u-b", "six"),
            message("m7", "r1", 7, "u-b", "seven"),
            message("m8", "r1", 8, "u-b", "eight"),
        ],
        has_more: false,
    });
    assert_eq!(state.store.last_seq("r1"), 8);
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Room(room_event(
        "r1",
        9,
        proto::room_event::Payload::Message(message("m9", "r1", 9, "u-b", "nine")),
    ))));
    assert_eq!(state.store.last_seq("r1"), 9);
    // Unread count uses room last_seq (updated by events) - last_read_seq.
    assert_eq!(state.unread_count("r1"), 4);
}

#[test]
fn history_watermark_survives_mutation_seqs_and_replays_buffered_live_events() {
    let mut state = ready_state("");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    let _ = state.take_effects();
    // Room r1 is at last_seq 5 with only message rows up to seq 4 (seq 5 was a
    // reaction/edit mutation that GetHistory cannot return).
    state.dispatch(Action::HistoryLoaded {
        room_id: "r1".into(),
        messages: vec![message("m4", "r1", 4, "u-a", "four")],
        has_more: false,
        initial: true,
    });
    let _ = state.take_effects();
    assert_eq!(state.store.last_seq("r1"), 5);

    // Next live event at seq 6 applies directly; no Gap/catch-up wedge.
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Room(room_event(
        "r1",
        6,
        proto::room_event::Payload::Message(message("m6", "r1", 6, "u-a", "six")),
    ))));
    assert!(state.store.message("r1", "m6").is_some());
    assert_eq!(state.store.last_seq("r1"), 6);
    assert!(
        state
            .take_effects()
            .iter()
            .all(|e| !matches!(e, Effect::CatchUp { .. })),
        "watermark seeded from room.last_seq must not trigger a catch-up"
    );

    // A live event past a mutation seq gaps; its payload is buffered while
    // catch-up fetches only the message rows, then replayed.
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Room(room_event(
        "r1",
        8,
        proto::room_event::Payload::Message(message("m7", "r1", 7, "u-a", "edited seven")),
    ))));
    assert!(
        state
            .take_effects()
            .iter()
            .any(|e| matches!(e, Effect::CatchUp { .. }))
    );
    assert!(state.store.message("r1", "m7").is_none());

    // Catch-up has no new message row (seq 8 itself was a mutation); the
    // watermark still advances to the server room watermark and the buffered
    // snapshot is applied instead of wedging forever on Gap.
    state.dispatch(Action::CatchUpLoaded {
        room_id: "r1".into(),
        messages: vec![],
        has_more: false,
    });
    assert_eq!(state.store.last_seq("r1"), 8);
    assert_eq!(
        state.store.message("r1", "m7").unwrap().text,
        "edited seven"
    );
    assert!(!state.history("r1").stale_gap);

    // Subsequent event at exact next seq applies with no further catch-up.
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Room(room_event(
        "r1",
        9,
        proto::room_event::Payload::Message(message("m9", "r1", 9, "u-a", "nine")),
    ))));
    assert_eq!(state.store.last_seq("r1"), 9);
    assert!(state.store.message("r1", "m9").is_some());
    assert!(
        state
            .take_effects()
            .iter()
            .all(|e| !matches!(e, Effect::CatchUp { .. }))
    );

    // A catch-up page whose first message row skips a mutation seq advances
    // past the hole (and has_more pages keep progressing instead of looping).
    state.dispatch(Action::RealtimeEvent(RealtimeEvent::Room(room_event(
        "r1",
        12,
        proto::room_event::Payload::Message(message("m12", "r1", 12, "u-a", "twelve")),
    ))));
    let _ = state.take_effects();
    state.dispatch(Action::CatchUpLoaded {
        room_id: "r1".into(),
        messages: vec![message("m11", "r1", 11, "u-a", "eleven")],
        has_more: true,
    });
    assert_eq!(state.store.last_seq("r1"), 11);
    state.dispatch(Action::CatchUpLoaded {
        room_id: "r1".into(),
        messages: vec![],
        has_more: false,
    });
    // Buffered live snapshot at seq 12 replays once the history pages end.
    assert_eq!(state.store.last_seq("r1"), 12);
    assert!(state.store.message("r1", "m12").is_some());
}

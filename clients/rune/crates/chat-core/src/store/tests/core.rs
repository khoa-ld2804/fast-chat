use super::{message, room_event};
use crate::proto;
use crate::store::{ChatStore, PendingSend, StoreApply};

#[test]
fn applies_room_events_strictly_in_sequence_and_detects_gaps() {
    let mut store = ChatStore::new();
    store.set_rooms([proto::Room {
        id: "r1".into(),
        name: "General".into(),
        last_seq: 1,
        ..Default::default()
    }]);
    store.set_history("r1", vec![message("r1", 1, "one")]);
    assert_eq!(store.last_seq("r1"), 1);

    let applied = store.apply_room_event(&room_event(
        "r1",
        2,
        proto::room_event::Payload::Message(message("r1", 2, "two")),
    ));
    assert_eq!(applied, StoreApply::Applied);
    assert_eq!(store.last_seq("r1"), 2);

    // Replay duplicate is ignored.
    assert_eq!(
        store.apply_room_event(&room_event(
            "r1",
            2,
            proto::room_event::Payload::Message(message("r1", 2, "two")),
        )),
        StoreApply::Duplicate
    );

    // Gap at 5 (expected 3).
    assert_eq!(
        store.apply_room_event(&room_event(
            "r1",
            5,
            proto::room_event::Payload::Message(message("r1", 5, "five")),
        )),
        StoreApply::Gap {
            expected_seq: 3,
            received_seq: 5
        }
    );
    assert_eq!(store.last_seq("r1"), 2);

    // Gap fill then live continues.
    store.fill_gap(
        "r1",
        vec![message("r1", 3, "three"), message("r1", 5, "five")],
    );
    assert_eq!(store.last_seq("r1"), 3);
    assert_eq!(
        store.apply_room_event(&room_event(
            "r1",
            4,
            proto::room_event::Payload::Message(message("r1", 4, "four")),
        )),
        StoreApply::Applied
    );
    let seqs: Vec<i64> = store.messages("r1").iter().map(|m| m.room_seq).collect();
    assert_eq!(seqs, vec![1, 2, 3, 4, 5]);
    assert_eq!(store.room("r1").unwrap().last_seq, 5);
}

#[test]
fn history_watermark_seeds_from_room_last_seq_and_skips_mutation_seqs() {
    let mut store = ChatStore::new();
    store.set_rooms([proto::Room {
        id: "r1".into(),
        name: "General".into(),
        last_seq: 10,
        ..Default::default()
    }]);
    // Latest message row is 4; seqs 5..10 were edits/reactions/pins/delete
    // mutations that GetHistory cannot return.
    store.set_history("r1", vec![message("r1", 4, "four")]);
    assert_eq!(store.last_seq("r1"), 10);
    // Next live event applies directly instead of wedging on a Gap.
    assert_eq!(
        store.apply_room_event(&room_event(
            "r1",
            11,
            proto::room_event::Payload::Message(message("r1", 11, "eleven")),
        )),
        StoreApply::Applied
    );
    assert_eq!(store.last_seq("r1"), 11);

    // Catch-up with a mutation hole between the cursor and the first
    // returned message row still advances the watermark so the next
    // catch-up page does not repeat the same rows forever.
    store.fill_catch_up("r1", vec![message("r1", 13, "thirteen")], 0);
    assert_eq!(store.last_seq("r1"), 13);
    store.fill_catch_up("r1", Vec::new(), 15);
    assert_eq!(store.last_seq("r1"), 15);
    assert_eq!(
        store.apply_room_event(&room_event(
            "r1",
            16,
            proto::room_event::Payload::Message(message("r1", 16, "sixteen")),
        )),
        StoreApply::Applied
    );
}

#[test]
fn viewer_neutral_broadcast_preserves_local_mine_reactions() {
    let mut store = ChatStore::new();
    store.set_rooms([proto::Room {
        id: "r1".into(),
        name: "General".into(),
        last_seq: 2,
        ..Default::default()
    }]);
    let mut existing = message("r1", 1, "hi");
    existing.reactions = vec![
        proto::MessageReaction {
            emoji: "👍".into(),
            count: 1,
            mine: true,
        },
        proto::MessageReaction {
            emoji: "❤️".into(),
            count: 1,
            mine: true,
        },
    ];
    store.set_history("r1", vec![existing]);
    // Broadcast snapshot is viewer-neutral (mine=false on every reaction)
    // and reflects a new reaction from another user.
    let mut snapshot = message("r1", 1, "hi edited");
    snapshot.reactions = vec![
        proto::MessageReaction {
            emoji: "👍".into(),
            count: 2,
            mine: false,
        },
        proto::MessageReaction {
            emoji: "🔥".into(),
            count: 1,
            mine: false,
        },
    ];
    store.apply_broadcast_snapshot(&room_event(
        "r1",
        2,
        proto::room_event::Payload::Message(snapshot),
    ));
    let cached = store.message("r1", "m1").unwrap();
    assert_eq!(cached.text, "hi edited");
    let thumbs = cached.reactions.iter().find(|r| r.emoji == "👍").unwrap();
    assert_eq!(thumbs.count, 2);
    assert!(
        thumbs.mine,
        "local own-reaction flag must survive broadcast"
    );
    let heart = cached.reactions.iter().find(|r| r.emoji == "❤️").unwrap();
    assert!(
        heart.mine,
        "local optimistic reaction must survive broadcast"
    );
    assert!(cached.reactions.iter().any(|r| r.emoji == "🔥" && !r.mine));
}

#[test]
fn delete_room_update_and_pending_confirmation() {
    let mut store = ChatStore::new();
    store.set_me(proto::User {
        id: "u1".into(),
        ..Default::default()
    });
    store.queue_pending(PendingSend {
        client_message_id: "c-local".into(),
        room_id: "r1".into(),
        text: "hello".into(),
        reply_to_message_id: String::new(),
        attachment_ids: vec![],
        attempts: 0,
        last_error: None,
    });
    let mut confirmed = message("r1", 1, "hello");
    confirmed.client_message_id = "c-local".into();
    assert!(store.confirm_pending("c-local", confirmed));
    assert!(store.pending().is_empty());

    // Delete at seq 2 clears text and sets tombstone.
    assert_eq!(
        store.apply_room_event(&room_event(
            "r1",
            2,
            proto::room_event::Payload::Deleted(proto::DeletedMessage {
                message_id: "m1".into(),
                deleted_by: "u1".into(),
                deleted_at_ms: 2500,
            }),
        )),
        StoreApply::Applied
    );
    let deleted = &store.messages("r1")[0];
    assert!(deleted.text.is_empty());
    assert_eq!(deleted.deleted_at.as_ref().unwrap().seconds, 2);

    // Room update upserts metadata.
    assert_eq!(
        store.apply_room_event(&room_event(
            "r1",
            3,
            proto::room_event::Payload::Room(proto::Room {
                id: "r1".into(),
                name: "Renamed".into(),
                ..Default::default()
            }),
        )),
        StoreApply::Applied
    );
    assert_eq!(store.room("r1").unwrap().name, "Renamed");

    // Failure increments attempts and keeps pending.
    store.queue_pending(PendingSend {
        client_message_id: "c2".into(),
        room_id: "r1".into(),
        text: "fail".into(),
        reply_to_message_id: String::new(),
        attachment_ids: vec![],
        attempts: 0,
        last_error: None,
    });
    store.fail_pending("c2", "offline");
    let pending = store.pending_for_room("r1");
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].attempts, 1);
    assert_eq!(pending[0].last_error.as_deref(), Some("offline"));
}

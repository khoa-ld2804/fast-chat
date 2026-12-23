use super::{message, room_event};
use crate::proto;
use crate::realtime::RealtimeEvent;
use crate::store::{ChatStore, PendingSend, StoreApply, StoreLimits};

#[test]
fn applies_ephemeral_and_user_events_and_read_state() {
    let mut store = ChatStore::new();
    store.set_me(proto::User {
        id: "u1".into(),
        ..Default::default()
    });
    store.set_history(
        "r1",
        vec![message("r1", 1, "a"), {
            let mut m = message("r1", 2, "b");
            m.sender_id = "u2".into();
            m
        }],
    );

    let typing = proto::TypingEvent {
        room_id: "r1".into(),
        user_id: "u2".into(),
        typing: true,
        sent_at_ms: 500,
    };
    assert_eq!(
        store.apply_event(&RealtimeEvent::Typing(typing)),
        StoreApply::Ignored
    );
    assert_eq!(store.typing("r1"), vec![("u2", 500)]);

    let presence = proto::PresenceEvent {
        room_id: "r1".into(),
        user_ids: vec!["u1".into(), "u2".into()],
        updated_at_ms: 600,
    };
    store.apply_event(&RealtimeEvent::Presence(presence));
    assert_eq!(store.presence("r1"), &["u1".to_string(), "u2".to_string()]);

    // Read state via UserEvent notification + summary.
    let user_event = proto::UserEvent {
        version: 1,
        r#type: proto::UserEventType::ReadStateUpdated as i32,
        sent_at_ms: 700,
        payload: Some(proto::user_event::Payload::ReadState(proto::ReadState {
            room_id: "r1".into(),
            user_id: "u1".into(),
            last_read_seq: 1,
            ..Default::default()
        })),
    };
    store.apply_event(&RealtimeEvent::User(user_event));
    assert_eq!(store.last_read_seq("r1"), 1);
    assert_eq!(store.unread_cached("r1"), 1);

    let revoked = proto::UserEvent {
        version: 1,
        r#type: proto::UserEventType::SessionRevoked as i32,
        payload: Some(proto::user_event::Payload::SessionRevoked(
            proto::SessionRevoked {
                session_id: "s1".into(),
                reason: "logout_all".into(),
            },
        )),
        ..Default::default()
    };
    store.apply_event(&RealtimeEvent::User(revoked));
    assert_eq!(store.session_revoked().unwrap().reason, "logout_all");

    let summary = proto::UserEvent {
        version: 1,
        r#type: proto::UserEventType::NotificationSummary as i32,
        payload: Some(proto::user_event::Payload::NotificationSummary(
            proto::NotificationSummary {
                unread_count: 4,
                latest_notification: None,
            },
        )),
        ..Default::default()
    };
    store.apply_event(&RealtimeEvent::User(summary));
    assert_eq!(store.notifications_unread(), 4);
    assert_eq!(store.event_log().len(), 5);
}

#[test]
fn bounds_messages_per_room_while_keeping_pending_outbox() {
    let mut store = ChatStore::with_limits(StoreLimits {
        max_cached_rooms: 4,
        max_messages_per_room: 3,
        max_event_log: 10,
        max_event_log_bytes: 64 * 1024,
    });
    store.set_rooms([proto::Room {
        id: "r1".into(),
        name: "General".into(),
        last_seq: 5,
        ..Default::default()
    }]);
    store.set_history(
        "r1",
        (1..=5)
            .map(|seq| message("r1", seq, &format!("m{seq}")))
            .collect(),
    );
    let seqs: Vec<i64> = store.messages("r1").iter().map(|m| m.room_seq).collect();
    assert_eq!(seqs, vec![3, 4, 5]);
    assert!(store.message("r1", "m1").is_none());
    assert!(store.message("r1", "m5").is_some());
    assert_eq!(store.last_seq("r1"), 5);

    let pending = PendingSend {
        client_message_id: "c1".into(),
        room_id: "r1".into(),
        text: "pending".into(),
        reply_to_message_id: String::new(),
        attachment_ids: vec![],
        attempts: 0,
        last_error: None,
    };
    store.queue_pending(pending.clone());
    // Confirming an own send also honours the per-room ring cap.
    assert!(store.confirm_pending(
        "c1",
        proto::Message {
            id: "m6".into(),
            room_id: "r1".into(),
            room_seq: 6,
            sender_id: "u1".into(),
            text: "own".into(),
            client_message_id: "c1".into(),
            ..Default::default()
        }
    ));
    let seqs: Vec<i64> = store.messages("r1").iter().map(|m| m.room_seq).collect();
    assert_eq!(seqs, vec![4, 5, 6]);

    // More live events evict older cache entries but never pending sends.
    store.queue_pending(PendingSend {
        client_message_id: "c2".into(),
        ..pending
    });
    for seq in 7..=10 {
        assert_eq!(
            store.apply_room_event(&room_event(
                "r1",
                seq,
                proto::room_event::Payload::Message(message("r1", seq, &format!("m{seq}"))),
            )),
            StoreApply::Applied
        );
    }
    let seqs: Vec<i64> = store.messages("r1").iter().map(|m| m.room_seq).collect();
    assert_eq!(seqs, vec![8, 9, 10]);
    assert_eq!(store.pending().len(), 1);
    assert_eq!(store.pending()[0].client_message_id, "c2");
}

#[test]
fn evicts_least_recently_used_room_cache() {
    let mut store = ChatStore::with_limits(StoreLimits {
        max_cached_rooms: 2,
        max_messages_per_room: 10,
        max_event_log: 10,
        max_event_log_bytes: 64 * 1024,
    });
    for room in ["r1", "r2"] {
        store.set_rooms([proto::Room {
            id: room.into(),
            name: room.into(),
            last_seq: 1,
            ..Default::default()
        }]);
        store.set_history(room, vec![message(room, 1, "one")]);
    }
    // Touch r1 so r2 becomes the least-recently-used room.
    store.set_rooms([proto::Room {
        id: "r1".into(),
        name: "r1".into(),
        last_seq: 1,
        ..Default::default()
    }]);
    store.set_history("r1", vec![message("r1", 1, "one")]);
    store.set_rooms([proto::Room {
        id: "r3".into(),
        name: "r3".into(),
        last_seq: 1,
        ..Default::default()
    }]);
    store.set_history("r3", vec![message("r3", 1, "one")]);
    assert_eq!(store.messages("r1").len(), 1);
    assert!(store.messages("r2").is_empty());
    assert_eq!(store.messages("r3").len(), 1);
}

#[test]
fn event_log_caps_by_count_and_byte_budget() {
    let mut count_store = ChatStore::with_limits(StoreLimits {
        max_event_log: 3,
        max_event_log_bytes: usize::MAX,
        ..StoreLimits::default()
    });
    for seq in 1..=6 {
        let typing = proto::TypingEvent {
            room_id: "r1".into(),
            user_id: format!("u{seq}"),
            typing: true,
            sent_at_ms: seq,
        };
        count_store.apply_event(&RealtimeEvent::Typing(typing));
    }
    assert_eq!(count_store.event_log().len(), 3);

    let byte_budget = 600;
    let mut byte_store = ChatStore::with_limits(StoreLimits {
        max_event_log: 100,
        max_event_log_bytes: byte_budget,
        ..StoreLimits::default()
    });
    byte_store.set_rooms([proto::Room {
        id: "r1".into(),
        name: "General".into(),
        ..Default::default()
    }]);
    for seq in 1..=6 {
        let text = "y".repeat(400);
        let event = room_event(
            "r1",
            seq,
            proto::room_event::Payload::Message(message("r1", seq, &text)),
        );
        assert_eq!(
            byte_store.apply_event(&RealtimeEvent::Room(event)),
            StoreApply::Applied
        );
        assert!(byte_store.event_log_bytes() <= byte_budget);
        assert!(!byte_store.event_log().is_empty());
    }
    assert!(byte_store.event_log().len() <= 2);
}

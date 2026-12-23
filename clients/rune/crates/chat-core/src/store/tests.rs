use crate::proto;

mod bounds;
mod core;

fn message(room_id: &str, seq: i64, text: &str) -> proto::Message {
    proto::Message {
        id: format!("m{seq}"),
        room_id: room_id.into(),
        room_seq: seq,
        sender_id: "u1".into(),
        text: text.into(),
        ..Default::default()
    }
}

fn room_event(room_id: &str, seq: i64, payload: proto::room_event::Payload) -> proto::RoomEvent {
    proto::RoomEvent {
        version: 1,
        room_id: room_id.into(),
        room_seq: seq,
        r#type: proto::EventType::MessageCreated as i32,
        committed_at_ms: seq * 1000,
        payload: Some(payload),
    }
}

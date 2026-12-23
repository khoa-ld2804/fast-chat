//! Decode Centrifugo publication payloads into the shared `chat.v1` event
//! types (`proto/chat/v1/{events,chat}.proto`).
//!
//! Payload bytes published on a channel:
//! - `room:<id>`: `RoomEvent`, or ephemeral `TypingEvent` / `PresenceEvent`
//!   (no seq, no replay),
//! - `user:<id>`: `UserEvent`,
//! - `project:<id>`: `ProjectEvent`.
//!
//! Wire-identical to the browser client
//! (`clients/web/src/data/realtime/remote.ts` `decodePublication`).

use prost::Message;

use crate::CoreError;
use crate::realtime::channels::{ChannelScope, parse_channel};

/// Typed realtime event matching the channel scope it arrived on.
#[derive(Debug, Clone, PartialEq)]
pub enum RealtimeEvent {
    Room(crate::proto::RoomEvent),
    Typing(crate::proto::TypingEvent),
    Presence(crate::proto::PresenceEvent),
    User(crate::proto::UserEvent),
    Project(crate::proto::ProjectEvent),
}

impl RealtimeEvent {
    /// Event-channel scope.
    pub fn scope(&self) -> ChannelScope {
        match self {
            RealtimeEvent::Room(_) | RealtimeEvent::Typing(_) | RealtimeEvent::Presence(_) => {
                ChannelScope::Room
            }
            RealtimeEvent::User(_) => ChannelScope::User,
            RealtimeEvent::Project(_) => ChannelScope::Project,
        }
    }

    /// Monotonic sequence for ordered apply (`room_seq` for room events,
    /// `seq` for project events, `0` for ephemeral/user events).
    pub fn seq(&self) -> i64 {
        match self {
            RealtimeEvent::Room(event) => event.room_seq,
            RealtimeEvent::Project(event) => event.seq,
            _ => 0,
        }
    }

    /// Durable events participate in contiguous room_seq / project revision
    /// apply; ephemeral typing/presence/read-state events do not.
    pub fn is_durable(&self) -> bool {
        match self {
            RealtimeEvent::Room(event) => event.room_seq > 0,
            RealtimeEvent::Project(_) => true,
            RealtimeEvent::Typing(_) | RealtimeEvent::Presence(_) | RealtimeEvent::User(_) => false,
        }
    }
}

/// Decode one Centrifugo publication payload according to its channel name.
///
/// Returns `Ok(None)` for unknown channels (forward compatible with channels
/// the session does not know about). Malformed payloads return an error so
/// callers can skip them without breaking delivery.
pub fn decode_publication(channel: &str, data: &[u8]) -> Result<Option<RealtimeEvent>, CoreError> {
    let Some((scope, _id)) = parse_channel(channel) else {
        return Ok(None);
    };
    if data.is_empty() {
        return Err(CoreError::Protocol(
            "empty realtime publication payload".into(),
        ));
    }
    let event = match scope {
        ChannelScope::Room => decode_room_payload(data)?,
        ChannelScope::User => RealtimeEvent::User(
            crate::proto::UserEvent::decode(data)
                .map_err(|e| CoreError::Protocol(format!("decode UserEvent: {e}")))?,
        ),
        ChannelScope::Project => RealtimeEvent::Project(
            crate::proto::ProjectEvent::decode(data)
                .map_err(|e| CoreError::Protocol(format!("decode ProjectEvent: {e}")))?,
        ),
    };
    Ok(Some(event))
}

/// Room channels multiplex durable `RoomEvent` with ephemeral `TypingEvent`
/// and `PresenceEvent`. `RoomEvent` starts with a varint version (tag 0x08)
/// while Typing/Presence start with `room_id` (tag 0x0a), matching the web
/// decoder's `looksTyping` check. Typing vs Presence overlap on fields 1-3,
/// so use the presence of field 4 (`sent_at_ms`, typing-only) and repeated
/// field 2 (`user_ids`, presence-only) to tell them apart.
fn decode_room_payload(data: &[u8]) -> Result<RealtimeEvent, CoreError> {
    let looks_typing = data.first() == Some(&0x0a);
    if looks_typing {
        let mut has_sent_at = false;
        let mut user_id_fields = 0u32;
        if let Some(fields) = scan_top_level_fields(data) {
            for field in fields {
                match field {
                    2 => user_id_fields += 1,
                    4 => has_sent_at = true,
                    _ => {}
                }
            }
        }
        let looks_presence = user_id_fields > 1 || (user_id_fields == 1 && !has_sent_at);
        if !looks_presence {
            if let Ok(event) = crate::proto::TypingEvent::decode(data) {
                if !event.room_id.is_empty() && !event.user_id.is_empty() {
                    return Ok(RealtimeEvent::Typing(event));
                }
            }
        } else if let Ok(event) = crate::proto::PresenceEvent::decode(data) {
            if !event.room_id.is_empty() {
                return Ok(RealtimeEvent::Presence(event));
            }
        }
    }
    if !looks_typing {
        if let Ok(event) = crate::proto::RoomEvent::decode(data) {
            if !event.room_id.is_empty() || event.room_seq > 0 || event.r#type != 0 {
                return Ok(RealtimeEvent::Room(event));
            }
        }
    }
    // Fallbacks for partial/edge payloads.
    if let Ok(event) = crate::proto::TypingEvent::decode(data) {
        if looks_typing && !event.room_id.is_empty() && !event.user_id.is_empty() {
            return Ok(RealtimeEvent::Typing(event));
        }
    }
    if let Ok(event) = crate::proto::PresenceEvent::decode(data) {
        if !event.room_id.is_empty() {
            return Ok(RealtimeEvent::Presence(event));
        }
    }
    if let Ok(event) = crate::proto::RoomEvent::decode(data) {
        if !event.room_id.is_empty() || event.room_seq > 0 || event.r#type != 0 {
            return Ok(RealtimeEvent::Room(event));
        }
    }
    Err(CoreError::Protocol(
        "publication is not a RoomEvent, TypingEvent or PresenceEvent".into(),
    ))
}

/// Return the top-level protobuf field numbers, or `None` on malformed wire
/// data (then strict decode attempts decide).
fn scan_top_level_fields(data: &[u8]) -> Option<Vec<u32>> {
    let mut fields = Vec::new();
    let mut pos = 0usize;
    while pos < data.len() {
        let (tag, next) = read_varint(data, pos)?;
        pos = next;
        fields.push((tag >> 3) as u32);
        match tag & 7 {
            0 => {
                let (_, next) = read_varint(data, pos)?;
                pos = next;
            }
            1 => pos += 8,
            2 => {
                let (len, next) = read_varint(data, pos)?;
                pos = next.checked_add(len as usize)?;
            }
            5 => pos += 4,
            _ => return None,
        }
        if pos > data.len() {
            return None;
        }
    }
    Some(fields)
}

fn read_varint(data: &[u8], mut pos: usize) -> Option<(u64, usize)> {
    let mut value = 0u64;
    let mut shift = 0u32;
    while pos < data.len() && shift < 64 {
        let byte = data[pos];
        pos += 1;
        value |= ((byte & 0x7f) as u64) << shift;
        if byte & 0x80 == 0 {
            return Some((value, pos));
        }
        shift += 7;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proto;
    use prost::Message;

    #[test]
    fn decodes_room_typing_presence_user_and_project_publications() {
        let room = proto::RoomEvent {
            version: 1,
            room_id: "r1".into(),
            room_seq: 9,
            r#type: proto::EventType::MessageCreated as i32,
            committed_at_ms: 1234,
            payload: Some(proto::room_event::Payload::Message(proto::Message {
                id: "m1".into(),
                room_id: "r1".into(),
                room_seq: 9,
                text: "hello".into(),
                ..Default::default()
            })),
        };
        let decoded = decode_publication("room:r1", &room.encode_to_vec())
            .unwrap()
            .unwrap();
        assert_eq!(decoded.scope(), ChannelScope::Room);
        assert_eq!(decoded.seq(), 9);
        assert!(decoded.is_durable());

        let typing = proto::TypingEvent {
            room_id: "r1".into(),
            user_id: "u1".into(),
            typing: true,
            sent_at_ms: 5,
        };
        let decoded = decode_publication("room:r1", &typing.encode_to_vec())
            .unwrap()
            .unwrap();
        assert!(matches!(decoded, RealtimeEvent::Typing(_)));
        assert!(!decoded.is_durable());
        assert_eq!(decoded.seq(), 0);

        let presence = proto::PresenceEvent {
            room_id: "r1".into(),
            user_ids: vec!["u1".into(), "u2".into()],
            updated_at_ms: 9,
        };
        let decoded = decode_publication("room:r1", &presence.encode_to_vec())
            .unwrap()
            .unwrap();
        assert!(matches!(decoded, RealtimeEvent::Presence(_)));

        let user = proto::UserEvent {
            version: 1,
            r#type: proto::UserEventType::ReadStateUpdated as i32,
            sent_at_ms: 44,
            payload: Some(proto::user_event::Payload::ReadState(proto::ReadState {
                room_id: "r1".into(),
                user_id: "u1".into(),
                last_read_seq: 8,
                ..Default::default()
            })),
        };
        let decoded = decode_publication("user:u1", &user.encode_to_vec())
            .unwrap()
            .unwrap();
        assert_eq!(decoded.scope(), ChannelScope::User);
        assert!(!decoded.is_durable());

        let project = proto::ProjectEvent {
            version: 1,
            project_id: "p1".into(),
            seq: 12,
            r#type: proto::ProjectEventType::TaskCreated as i32,
            sent_at_ms: 55,
            payload: Some(proto::project_event::Payload::Task(proto::Task {
                id: "t1".into(),
                project_id: "p1".into(),
                title: "Ship".into(),
                ..Default::default()
            })),
        };
        let decoded = decode_publication("project:p1", &project.encode_to_vec())
            .unwrap()
            .unwrap();
        assert_eq!(decoded.seq(), 12);
        assert_eq!(decoded.scope(), ChannelScope::Project);
        assert!(decoded.is_durable());

        assert_eq!(decode_publication("other:x", &[1, 2]).unwrap(), None);
        assert!(decode_publication("room:r1", &[]).is_err());
        assert!(decode_publication("room:r1", &[0xff, 0xff]).is_err());
    }
}

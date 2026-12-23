//! Protobuf payload codec for cached room snapshots and metadata.
//!
//! Payloads are stored directly as redb values: prost-encoded
//! `StoredRoomWire` bytes for room pages and metadata, raw caller bytes for
//! blobs. redb provides page checksums, ACID transactions and crash recovery,
//! so there is no extra frame/magic/CRC layer here.

use chat_proto::v1 as proto;
use prost::Message;

use crate::error::CacheError;

/// Upper bound on messages accepted for a single room snapshot (config may
/// lower it; this hard cap also bounds allocation while decoding).
pub const MAX_ROOM_MESSAGES_PER_ENTRY: usize = 50_000;
/// Upper bound on an encoded metadata payload.
pub const MAX_META_ENTRY_BYTES: usize = 64 * 1024;

/// Per-room cache metadata kept alongside (or without) the message page.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct StoredRoomMeta {
    pub room_id: String,
    /// Highest room_seq known when the snapshot was taken.
    pub last_seq: i64,
    /// Last local read position at snapshot time.
    pub read_seq: i64,
}

/// A cold room message page plus its sequence/read metadata.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct RoomSnapshot {
    pub room_id: String,
    pub last_seq: i64,
    pub read_seq: i64,
    /// Messages of one room; ascending `room_seq` with unique seqs.
    pub messages: Vec<proto::Message>,
}

impl RoomSnapshot {
    pub fn new(
        room_id: impl Into<String>,
        last_seq: i64,
        read_seq: i64,
        messages: Vec<proto::Message>,
    ) -> Self {
        Self {
            room_id: room_id.into(),
            last_seq,
            read_seq,
            messages,
        }
    }
}

/// Wire-only wrapper; tag numbers are part of the on-disk payload format and
/// must never be renumbered (bump a payload version instead if ever needed).
#[derive(Clone, PartialEq, Message)]
struct StoredRoomWire {
    #[prost(string, tag = "1")]
    room_id: String,
    #[prost(int64, tag = "2")]
    last_seq: i64,
    #[prost(int64, tag = "3")]
    read_seq: i64,
    #[prost(message, repeated, tag = "4")]
    messages: Vec<proto::Message>,
}

/// Validate a cache key/room id before it is used as a database key.
///
/// Allowed: 1..=128 ASCII bytes of `A-Z a-z 0-9 - _ .`, not starting with
/// `.`. Keeps keys path-safe (also used for any future file-level tooling)
/// and rejects control characters/separators.
pub fn validate_key(kind: &'static str, key: &str) -> Result<(), CacheError> {
    if key.is_empty() {
        return Err(CacheError::InvalidKey {
            kind,
            reason: "empty",
        });
    }
    if key.len() > 128 {
        return Err(CacheError::InvalidKey {
            kind,
            reason: "longer than 128 bytes",
        });
    }
    if key.starts_with('.') {
        return Err(CacheError::InvalidKey {
            kind,
            reason: "must not start with '.'",
        });
    }
    if !key
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        return Err(CacheError::InvalidKey {
            kind,
            reason: "only ASCII alphanumerics, '-', '_' and '.' are allowed",
        });
    }
    Ok(())
}

/// Encode a room snapshot into a redb value payload.
///
/// Validates: key-safe `room_id`, non-negative sequences, `read_seq <=
/// last_seq`, non-empty unique message ids, positive unique `room_seq`
/// values and matching message `room_id` when set. Messages are written in
/// ascending `room_seq` order.
pub fn encode_room(snapshot: &RoomSnapshot) -> Result<Vec<u8>, CacheError> {
    validate_key("room_id", &snapshot.room_id)?;
    if snapshot.last_seq < 0 {
        return Err(CacheError::InvalidInput("last_seq must be non-negative"));
    }
    if snapshot.read_seq < 0 {
        return Err(CacheError::InvalidInput("read_seq must be non-negative"));
    }
    if snapshot.read_seq > snapshot.last_seq {
        return Err(CacheError::InvalidInput("read_seq exceeds last_seq"));
    }
    if snapshot.messages.len() > MAX_ROOM_MESSAGES_PER_ENTRY {
        return Err(CacheError::InvalidInput(
            "too many messages for one room snapshot",
        ));
    }

    let mut ordered: Vec<&proto::Message> = snapshot.messages.iter().collect();
    ordered.sort_by_key(|m| m.room_seq);
    let mut previous_seq = 0i64;
    for message in &ordered {
        if message.room_seq <= previous_seq {
            return Err(CacheError::InvalidInput(
                "messages must have positive unique room_seq",
            ));
        }
        if message.id.is_empty() {
            return Err(CacheError::InvalidInput("message id must not be empty"));
        }
        if !message.room_id.is_empty() && message.room_id != snapshot.room_id {
            return Err(CacheError::InvalidInput("message belongs to another room"));
        }
        previous_seq = message.room_seq;
    }

    let wire = StoredRoomWire {
        room_id: snapshot.room_id.clone(),
        last_seq: snapshot.last_seq,
        read_seq: snapshot.read_seq,
        messages: ordered.into_iter().cloned().collect(),
    };
    Ok(wire.encode_to_vec())
}

/// Decode a room payload, verifying that it belongs to `expected_room_id` and
/// respects `max_messages`. Output messages are sorted ascending by
/// `room_seq`.
pub fn decode_room(
    bytes: &[u8],
    expected_room_id: &str,
    max_messages: usize,
) -> Result<RoomSnapshot, CacheError> {
    validate_key("room_id", expected_room_id)?;
    let wire = StoredRoomWire::decode(bytes)
        .map_err(|_| CacheError::Corrupt("invalid room protobuf payload"))?;
    let effective_max = max_messages.min(MAX_ROOM_MESSAGES_PER_ENTRY);
    if wire.messages.len() > effective_max {
        return Err(CacheError::Corrupt("room message count exceeds limit"));
    }
    if wire.room_id != expected_room_id {
        return Err(CacheError::Corrupt("room id mismatch"));
    }
    if wire.last_seq < 0 || wire.read_seq < 0 || wire.read_seq > wire.last_seq {
        return Err(CacheError::Corrupt("invalid room sequence metadata"));
    }
    let mut messages = wire.messages;
    messages.sort_by_key(|m| m.room_seq);
    let mut previous_seq = 0i64;
    for message in &messages {
        if message.room_seq <= previous_seq {
            return Err(CacheError::Corrupt(
                "messages have non-positive or duplicate room_seq",
            ));
        }
        if message.id.is_empty() {
            return Err(CacheError::Corrupt("message with empty id"));
        }
        if !message.room_id.is_empty() && message.room_id != expected_room_id {
            return Err(CacheError::Corrupt("message belongs to another room"));
        }
        previous_seq = message.room_seq;
    }
    Ok(RoomSnapshot {
        room_id: wire.room_id,
        last_seq: wire.last_seq,
        read_seq: wire.read_seq,
        messages,
    })
}

/// Encode room metadata (`last_seq` / `read_seq`, no messages).
pub fn encode_meta(meta: &StoredRoomMeta) -> Result<Vec<u8>, CacheError> {
    validate_key("room_id", &meta.room_id)?;
    if meta.last_seq < 0 || meta.read_seq < 0 || meta.read_seq > meta.last_seq {
        return Err(CacheError::InvalidInput("invalid room sequence metadata"));
    }
    let wire = StoredRoomWire {
        room_id: meta.room_id.clone(),
        last_seq: meta.last_seq,
        read_seq: meta.read_seq,
        messages: Vec::new(),
    };
    Ok(wire.encode_to_vec())
}

/// Decode a metadata payload, verifying the room id and that no messages are
/// smuggled in.
pub fn decode_meta(bytes: &[u8], expected_room_id: &str) -> Result<StoredRoomMeta, CacheError> {
    validate_key("room_id", expected_room_id)?;
    let wire = StoredRoomWire::decode(bytes)
        .map_err(|_| CacheError::Corrupt("invalid room metadata protobuf payload"))?;
    if wire.room_id != expected_room_id {
        return Err(CacheError::Corrupt("room id mismatch"));
    }
    if !wire.messages.is_empty() {
        return Err(CacheError::Corrupt("metadata entry carries messages"));
    }
    if wire.last_seq < 0 || wire.read_seq < 0 || wire.read_seq > wire.last_seq {
        return Err(CacheError::Corrupt("invalid room sequence metadata"));
    }
    Ok(StoredRoomMeta {
        room_id: wire.room_id,
        last_seq: wire.last_seq,
        read_seq: wire.read_seq,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msg(room: &str, seq: i64, text: &str) -> proto::Message {
        proto::Message {
            id: format!("m{seq}"),
            room_id: room.into(),
            room_seq: seq,
            text: text.into(),
            ..Default::default()
        }
    }

    #[test]
    fn room_snapshot_round_trip_sorts_and_preserves_fields() {
        let mut late = msg("r1", 3, "three");
        late.pinned = true;
        let snapshot = RoomSnapshot::new(
            "r1",
            10,
            3,
            vec![msg("r1", 2, "two"), late.clone(), msg("r1", 1, "one")],
        );
        let encoded = encode_room(&snapshot).unwrap();
        let decoded = decode_room(&encoded, "r1", 200).unwrap();
        assert_eq!(decoded.last_seq, 10);
        assert_eq!(decoded.read_seq, 3);
        let seqs: Vec<i64> = decoded.messages.iter().map(|m| m.room_seq).collect();
        assert_eq!(seqs, vec![1, 2, 3]);
        assert!(decoded.messages[2].pinned);
        assert_eq!(decoded.messages[2].text, "three");

        assert!(decode_room(&encoded, "r2", 200).is_err());
        assert!(decode_room(&encoded, "r1", 2).is_err());
        assert!(matches!(
            decode_room(b"not protobuf", "r1", 200),
            Err(CacheError::Corrupt(_))
        ));
        // A blob-like payload with a mismatched/empty room id is corrupt.
        let other = encode_room(&RoomSnapshot::new("r9", 1, 0, vec![])).unwrap();
        assert!(matches!(
            decode_room(&other, "r1", 200),
            Err(CacheError::Corrupt(_))
        ));
    }

    #[test]
    fn room_encode_rejects_invalid_snapshots() {
        assert!(encode_room(&RoomSnapshot::new("../x", 1, 0, vec![])).is_err());
        assert!(encode_room(&RoomSnapshot::new("r1", -1, 0, vec![])).is_err());
        assert!(encode_room(&RoomSnapshot::new("r1", 5, 6, vec![])).is_err());
        let dup = vec![msg("r1", 1, "a"), msg("r1", 1, "b")];
        assert!(encode_room(&RoomSnapshot::new("r1", 2, 0, dup)).is_err());
        let zero = vec![msg("r1", 0, "a")];
        assert!(encode_room(&RoomSnapshot::new("r1", 2, 0, zero)).is_err());
        let foreign = vec![msg("r2", 1, "a")];
        assert!(encode_room(&RoomSnapshot::new("r1", 2, 0, foreign)).is_err());
        let empty_id = vec![proto::Message {
            id: String::new(),
            room_id: "r1".into(),
            room_seq: 1,
            ..Default::default()
        }];
        assert!(encode_room(&RoomSnapshot::new("r1", 2, 0, empty_id)).is_err());
    }

    #[test]
    fn metadata_round_trip_and_validation() {
        let meta = StoredRoomMeta {
            room_id: "r1".into(),
            last_seq: 50,
            read_seq: 42,
        };
        let encoded = encode_meta(&meta).unwrap();
        assert!(encoded.len() < 64);
        assert_eq!(decode_meta(&encoded, "r1").unwrap(), meta);
        assert!(decode_meta(&encoded, "r2").is_err());
        assert!(decode_meta(b"garbage", "r1").is_err());
        assert!(encode_meta(&StoredRoomMeta {
            room_id: "r1".into(),
            last_seq: 5,
            read_seq: 6,
        })
        .is_err());
        assert!(encode_meta(&StoredRoomMeta {
            room_id: "../x".into(),
            last_seq: 5,
            read_seq: 0,
        })
        .is_err());

        // A room payload carrying messages must not decode as metadata.
        let room_bytes = encode_room(&RoomSnapshot::new("r1", 3, 0, vec![msg("r1", 1, "x")])).unwrap();
        assert!(matches!(
            decode_meta(&room_bytes, "r1"),
            Err(CacheError::Corrupt(_))
        ));
        // Metadata payload must not decode as a room with messages? It does
        // decode as an empty room page only if explicitly requested; stores
        // keep tables separate, and the store validates message cap.
        assert!(decode_room(&encoded, "r1", 200).is_ok());
    }

    #[test]
    fn key_validation_rules() {
        for ok in ["r1", "room-abc_123", "a.b", "A0", &"x".repeat(128)] {
            assert!(validate_key("room_id", ok).is_ok(), "{ok}");
        }
        for bad in [
            "",
            ".",
            "..",
            ".hidden",
            "../etc",
            "a/b",
            "a\\b",
            "with space",
            "nul\0",
            "semi;colon",
            "a:b",
            &"x".repeat(129),
        ] {
            assert!(validate_key("room_id", bad).is_err(), "{bad}");
        }
    }
}

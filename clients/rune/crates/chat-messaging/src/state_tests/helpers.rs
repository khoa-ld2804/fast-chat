pub(super) use chat_core::proto;
pub(super) use chat_core::realtime::{RealtimeEvent, RealtimeStatus, RealtimeUpdate};
pub(super) use chat_core::store::PendingSend;
pub(super) use chat_platform::PickedFile;

pub(super) use crate::limits::{MAX_UPLOAD_BYTES, TYPING_TTL_MS};
pub(super) use crate::state::{Action, ConnectionPhase, Effect, MessagingError, MessagingState};
pub(super) use crate::upload::{UploadError, UploadStage};
pub(super) fn ts(ms: i64) -> Option<prost_types::Timestamp> {
    Some(prost_types::Timestamp {
        seconds: ms / 1000,
        nanos: (ms % 1000 * 1_000_000) as i32,
    })
}

pub(super) fn user(id: &str, name: &str) -> proto::User {
    proto::User {
        id: id.into(),
        handle: name.to_ascii_lowercase(),
        display_name: name.into(),
        ..Default::default()
    }
}

pub(super) fn room(id: &str, kind: proto::RoomKind, name: &str, last_seq: i64) -> proto::Room {
    proto::Room {
        id: id.into(),
        kind: kind as i32,
        name: name.into(),
        owner_id: "u-me".into(),
        last_seq,
        last_activity_at_ms: 1_000,
        workspace_id: "ws1".into(),
        ..Default::default()
    }
}

pub(super) fn message(
    id: &str,
    room_id: &str,
    seq: i64,
    sender: &str,
    text: &str,
) -> proto::Message {
    proto::Message {
        id: id.into(),
        room_id: room_id.into(),
        room_seq: seq,
        sender_id: sender.into(),
        kind: proto::MessageKind::Text as i32,
        text: text.into(),
        created_at: ts(1_000 + seq * 1000),
        ..Default::default()
    }
}

pub(super) fn room_event(
    room_id: &str,
    seq: i64,
    payload: proto::room_event::Payload,
) -> proto::RoomEvent {
    proto::RoomEvent {
        version: 1,
        room_id: room_id.into(),
        room_seq: seq,
        r#type: proto::EventType::MessageCreated as i32,
        committed_at_ms: seq * 1000,
        payload: Some(payload),
    }
}

pub(super) fn ready_state(text: &str) -> MessagingState {
    let mut state = MessagingState::new();
    state.store.set_me(user("u-me", "Me"));
    state.connection = ConnectionPhase::Online;
    state.dispatch(Action::WorkspacesLoaded {
        workspaces: vec![proto::Workspace {
            id: "ws1".into(),
            name: "Acme".into(),
            ..Default::default()
        }],
        active_workspace_id: Some("ws1".into()),
    });
    assert_eq!(
        state.take_effects(),
        vec![Effect::LoadRooms {
            workspace_id: Some("ws1".into())
        }]
    );
    state.dispatch(Action::RoomsLoaded {
        workspace_id: Some("ws1".into()),
        rooms: vec![
            room("r1", proto::RoomKind::Group, "general", 5),
            room("r2", proto::RoomKind::Direct, "DM", 2),
        ],
        read_states: vec![proto::ReadState {
            room_id: "r1".into(),
            user_id: "u-me".into(),
            last_read_seq: 3,
            ..Default::default()
        }],
    });
    let effects = state.take_effects();
    assert!(matches!(effects[0], Effect::UpdateRealtimeChannels { .. }));
    let _ = text;
    state
}

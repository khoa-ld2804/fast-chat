use crate::proto;
use crate::realtime::RealtimeEvent;

use super::state::RoomMessages;

pub(super) fn trim_room_cache(cache: &mut RoomMessages, max_messages: usize) {
    while cache.by_seq.len() > max_messages {
        let Some((&seq, _)) = cache.by_seq.iter().next() else {
            break;
        };
        if let Some(message) = cache.by_seq.remove(&seq) {
            cache.by_id.remove(&message.id);
        }
    }
}

pub(super) fn mark_deleted(cache: &mut RoomMessages, deleted: &proto::DeletedMessage) {
    if let Some(seq) = cache.by_id.get(&deleted.message_id).copied() {
        if let Some(message) = cache.by_seq.get_mut(&seq) {
            message.text.clear();
            message.deleted_at = Some(prost_types::Timestamp {
                seconds: deleted.deleted_at_ms / 1000,
                nanos: ((deleted.deleted_at_ms % 1000) * 1_000_000) as i32,
            });
        }
    }
}

/// Preserve local `mine` reaction flags and optimistic own reactions when a
/// viewer-neutral broadcast snapshot (all `mine=false`) replaces a message.
fn merge_reactions(existing: Option<&proto::Message>, incoming: &mut proto::Message) {
    let Some(existing) = existing else {
        return;
    };
    if incoming.reactions.iter().any(|r| r.mine) {
        // Viewer-specific snapshot (history/RPC response) is authoritative.
        return;
    }
    for reaction in &mut incoming.reactions {
        if reaction.count == 0 {
            continue;
        }
        if existing
            .reactions
            .iter()
            .any(|old| old.emoji == reaction.emoji && old.mine)
        {
            reaction.mine = true;
        }
    }
    for old in &existing.reactions {
        if old.mine && old.count > 0 && !incoming.reactions.iter().any(|r| r.emoji == old.emoji) {
            incoming.reactions.push(old.clone());
        }
    }
}

pub(super) fn advance_contiguous(cache: &mut RoomMessages) {
    while cache.by_seq.contains_key(&(cache.last_seq + 1)) {
        cache.last_seq += 1;
    }
}

pub(super) fn insert_message_preserving_mine(
    cache: &mut RoomMessages,
    mut message: proto::Message,
) {
    if message.room_seq <= 0 {
        return;
    }
    let existing = cache.by_seq.get(&message.room_seq);
    merge_reactions(existing, &mut message);
    insert_message(cache, message);
}

pub(super) fn insert_message(cache: &mut RoomMessages, message: proto::Message) {
    if message.room_seq <= 0 {
        return;
    }
    if let Some(old_seq) = cache.by_id.get(&message.id).copied() {
        if old_seq != message.room_seq {
            cache.by_seq.remove(&old_seq);
        }
    }
    cache.by_id.insert(message.id.clone(), message.room_seq);
    cache.by_seq.insert(message.room_seq, message);
}

pub(super) fn event_approx_bytes(channel: &str, event: &RealtimeEvent) -> usize {
    let payload = match event {
        RealtimeEvent::Room(e) => <proto::RoomEvent as prost::Message>::encoded_len(e),
        RealtimeEvent::Typing(e) => <proto::TypingEvent as prost::Message>::encoded_len(e),
        RealtimeEvent::Presence(e) => <proto::PresenceEvent as prost::Message>::encoded_len(e),
        RealtimeEvent::User(e) => <proto::UserEvent as prost::Message>::encoded_len(e),
        RealtimeEvent::Project(e) => <proto::ProjectEvent as prost::Message>::encoded_len(e),
    };
    // Payload + channel copy + enum/queue bookkeeping overhead.
    payload.saturating_add(channel.len()).saturating_add(24)
}

pub(super) fn channel_for_event(event: &RealtimeEvent) -> String {
    match event {
        RealtimeEvent::Room(room) => format!("room:{}", room.room_id),
        RealtimeEvent::Typing(typing) => format!("room:{}", typing.room_id),
        RealtimeEvent::Presence(presence) => format!("room:{}", presence.room_id),
        RealtimeEvent::User(_) => "user".into(),
        RealtimeEvent::Project(project) => format!("project:{}", project.project_id),
    }
}

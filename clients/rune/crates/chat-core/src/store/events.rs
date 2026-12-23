use crate::proto;
use crate::realtime::RealtimeEvent;

use super::helpers::{insert_message_preserving_mine, mark_deleted};
use super::state::ChatStore;
use super::types::StoreApply;

impl ChatStore {
    /// Apply a durable room event using the contiguous `room_seq` rule.
    ///
    /// `RoomEvent` published by the core always carries a room_seq >= 1.
    pub fn apply_room_event(&mut self, event: &proto::RoomEvent) -> StoreApply {
        if event.room_id.is_empty() || event.room_seq <= 0 {
            return StoreApply::Ignored;
        }
        let last_seq = self
            .messages
            .get(&event.room_id)
            .map(|cache| cache.last_seq)
            .unwrap_or(0);
        if event.room_seq <= last_seq {
            // Already seen? Idempotently refresh message body (updates may
            // arrive as a later event with the same seq only in replay).
            return StoreApply::Duplicate;
        }
        let expected = last_seq + 1;
        if event.room_seq != expected {
            return StoreApply::Gap {
                expected_seq: expected,
                received_seq: event.room_seq,
            };
        }
        match &event.payload {
            Some(proto::room_event::Payload::Message(message)) => {
                let cache = self.cache_mut(&event.room_id);
                insert_message_preserving_mine(cache, message.clone());
            }
            Some(proto::room_event::Payload::Deleted(deleted)) => {
                let cache = self.cache_mut(&event.room_id);
                mark_deleted(cache, deleted);
            }
            Some(proto::room_event::Payload::Room(room)) => {
                let mut room = room.clone();
                if room.id.is_empty() {
                    // Some broadcasts omit id; fill from envelope.
                    room.id = event.room_id.clone();
                }
                self.upsert_room(room);
            }
            _ => {}
        }
        let max_cached = {
            let cache = self.cache_mut(&event.room_id);
            cache.last_seq = event.room_seq;
            cache.by_seq.keys().next_back().copied().unwrap_or(0)
        };
        self.finish_cache(&event.room_id);
        if let Some(room) = self.rooms.get_mut(&event.room_id) {
            room.last_seq = room.last_seq.max(event.room_seq).max(max_cached);
        }
        StoreApply::Applied
    }

    /// Apply any decoded realtime event. User events update read state/session
    /// revocation/notifications; project events update project access.
    pub fn apply_event(&mut self, event: &RealtimeEvent) -> StoreApply {
        let result = match event {
            RealtimeEvent::Room(room_event) => self.apply_room_event(room_event),
            RealtimeEvent::Typing(typing) => {
                if typing.typing {
                    self.typing
                        .entry(typing.room_id.clone())
                        .or_default()
                        .insert(typing.user_id.clone(), typing.sent_at_ms);
                } else if let Some(map) = self.typing.get_mut(&typing.room_id) {
                    map.remove(&typing.user_id);
                }
                StoreApply::Ignored
            }
            RealtimeEvent::Presence(presence) => {
                self.presence
                    .insert(presence.room_id.clone(), presence.user_ids.clone());
                StoreApply::Ignored
            }
            RealtimeEvent::User(user_event) => {
                self.apply_user_event(user_event);
                StoreApply::Ignored
            }
            RealtimeEvent::Project(_) => {
                // Project feature stores (tasks/sections/labels/comments)
                // apply ProjectEvent payloads in their own module; access
                // changes arrive as UserEvent.ProjectAccessChanged.
                StoreApply::Ignored
            }
        };
        self.log_event(event);
        result
    }

    fn apply_user_event(&mut self, event: &proto::UserEvent) {
        match &event.payload {
            Some(proto::user_event::Payload::ReadState(read)) => {
                let entry = self.read_state.entry(read.room_id.clone()).or_insert(0);
                *entry = (*entry).max(read.last_read_seq);
            }
            Some(proto::user_event::Payload::SessionRevoked(revoked)) => {
                self.session_revoked = Some(revoked.clone());
            }
            Some(proto::user_event::Payload::MembershipChanged(change)) => {
                if change.room_event == "left" || change.room_event == "removed" {
                    self.remove_room(&change.room_id);
                }
            }
            Some(proto::user_event::Payload::NotificationSummary(summary)) => {
                self.notifications_unread = summary.unread_count;
                self.latest_notification = summary.latest_notification.clone();
            }
            Some(proto::user_event::Payload::ProjectAccessChanged(changed)) => {
                self.project_access
                    .insert(changed.project_id.clone(), changed.clone());
            }
            None => {}
        }
    }
}

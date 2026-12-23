use crate::proto;
use crate::realtime::RealtimeEvent;

use super::state::ChatStore;

impl ChatStore {
    // ---------- Read state / typing / presence ----------

    /// Apply `MessageService.MarkRead` or a user read-state event.
    pub fn set_last_read_seq(&mut self, room_id: &str, seq: i64) {
        let entry = self.read_state.entry(room_id.to_owned()).or_insert(0);
        *entry = (*entry).max(seq);
    }

    pub fn last_read_seq(&self, room_id: &str) -> i64 {
        self.read_state.get(room_id).copied().unwrap_or(0)
    }

    /// Unread count estimate from cached messages (UI can refine with server
    /// summary; capped by cache size).
    pub fn unread_cached(&self, room_id: &str) -> usize {
        let read = self.last_read_seq(room_id);
        let me = self.me.as_ref().map(|u| u.id.as_str()).unwrap_or("");
        self.messages
            .get(room_id)
            .map(|cache| {
                cache
                    .by_seq
                    .values()
                    .filter(|m| m.room_seq > read && m.sender_id != me && m.deleted_at.is_none())
                    .count()
            })
            .unwrap_or(0)
    }

    /// Typing user ids with `sent_at_ms` so UI can expire at 5s TTL.
    pub fn typing(&self, room_id: &str) -> Vec<(&str, i64)> {
        self.typing
            .get(room_id)
            .map(|map| map.iter().map(|(id, ms)| (id.as_str(), *ms)).collect())
            .unwrap_or_default()
    }

    pub fn presence(&self, room_id: &str) -> &[String] {
        self.presence.get(room_id).map(Vec::as_slice).unwrap_or(&[])
    }

    pub fn session_revoked(&self) -> Option<&proto::SessionRevoked> {
        self.session_revoked.as_ref()
    }

    pub fn clear_session_revoked(&mut self) {
        self.session_revoked = None;
    }

    pub fn notifications_unread(&self) -> u32 {
        self.notifications_unread
    }

    pub fn latest_notification(&self) -> Option<&proto::Notification> {
        self.latest_notification.as_ref()
    }

    pub fn project_access(&self, project_id: &str) -> Option<&proto::ProjectAccessChanged> {
        self.project_access.get(project_id)
    }

    /// Bounded log of applied realtime events (newest last), capped by both
    /// entry count and approximate payload bytes.
    pub fn event_log(&self) -> Vec<(&str, &RealtimeEvent)> {
        self.event_log
            .iter()
            .map(|entry| (entry.channel.as_str(), &entry.event))
            .collect()
    }

    /// Approximate bytes currently held by the applied-event log.
    pub fn event_log_bytes(&self) -> usize {
        self.event_log_bytes
    }
}

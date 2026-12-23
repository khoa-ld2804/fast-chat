use crate::proto;

use super::helpers::{advance_contiguous, insert_message};
use super::state::ChatStore;
use super::types::PendingSend;

impl ChatStore {
    // ---------- Pending sends (optimistic) ----------

    pub fn queue_pending(&mut self, pending: PendingSend) {
        self.pending
            .insert(pending.client_message_id.clone(), pending);
    }

    /// Confirm a pending send with the server-committed message. Inserts the
    /// message even if its room_seq is above the contiguous watermark; the
    /// next live event/gap-fill resolves ordering.
    pub fn confirm_pending(&mut self, client_message_id: &str, message: proto::Message) -> bool {
        let removed = self.pending.remove(client_message_id).is_some()
            || self.pending.remove(&message.client_message_id).is_some();
        if !message.room_id.is_empty() && message.room_seq > 0 {
            let room_id = message.room_id.clone();
            let max_cached;
            {
                let cache = self.cache_mut(&room_id);
                insert_message(cache, message);
                advance_contiguous(cache);
                max_cached = cache.by_seq.keys().next_back().copied().unwrap_or(0);
            }
            self.finish_cache(&room_id);
            if let Some(room) = self.rooms.get_mut(&room_id) {
                room.last_seq = room.last_seq.max(max_cached);
            }
        }
        removed
    }

    pub fn fail_pending(&mut self, client_message_id: &str, error: impl Into<String>) {
        if let Some(pending) = self.pending.get_mut(client_message_id) {
            pending.attempts = pending.attempts.saturating_add(1);
            pending.last_error = Some(error.into());
        }
    }

    pub fn pending(&self) -> Vec<&PendingSend> {
        self.pending.values().collect()
    }

    pub fn pending_for_room(&self, room_id: &str) -> Vec<&PendingSend> {
        self.pending
            .values()
            .filter(|p| p.room_id == room_id)
            .collect()
    }

    /// Number of queued outgoing messages for a room.
    pub fn pending_count_for_room(&self, room_id: &str) -> usize {
        self.pending
            .values()
            .filter(|p| p.room_id == room_id)
            .count()
    }

    /// Borrow the `index`-th queued outgoing message for a room.
    pub fn pending_for_room_at(&self, room_id: &str, index: usize) -> Option<&PendingSend> {
        self.pending
            .values()
            .filter(|p| p.room_id == room_id)
            .nth(index)
    }

    pub fn remove_pending(&mut self, client_message_id: &str) -> Option<PendingSend> {
        self.pending.remove(client_message_id)
    }
}

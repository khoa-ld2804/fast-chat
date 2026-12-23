use crate::proto;

use super::state::{ChatStore, RoomMessages};

impl ChatStore {
    // ---------- Rooms ----------

    /// Replace the room list from `RoomService.ListRooms` preserving order.
    pub fn set_rooms(&mut self, rooms: impl IntoIterator<Item = proto::Room>) {
        self.rooms.clear();
        self.room_order.clear();
        for room in rooms {
            if room.id.is_empty() {
                continue;
            }
            if !self.rooms.contains_key(&room.id) {
                self.room_order.push(room.id.clone());
            }
            self.rooms.insert(room.id.clone(), room);
        }
    }

    /// Insert/update a room. Existing messages stay cached.
    pub fn upsert_room(&mut self, room: proto::Room) {
        if room.id.is_empty() {
            return;
        }
        if !self.rooms.contains_key(&room.id) {
            self.room_order.push(room.id.clone());
        }
        self.rooms.insert(room.id.clone(), room);
    }

    pub fn rooms(&self) -> Vec<&proto::Room> {
        self.room_order
            .iter()
            .filter_map(|id| self.rooms.get(id))
            .collect()
    }

    /// Number of indexed rooms (zero-allocation lookup for virtualized lists).
    pub fn room_count(&self) -> usize {
        self.room_order
            .iter()
            .filter(|id| self.rooms.contains_key(*id))
            .count()
    }

    /// Borrow the `index`-th room in insertion order without allocating the list.
    pub fn room_at(&self, index: usize) -> Option<&proto::Room> {
        self.room_order
            .iter()
            .filter_map(|id| self.rooms.get(id))
            .nth(index)
    }

    pub fn room(&self, room_id: &str) -> Option<&proto::Room> {
        self.rooms.get(room_id)
    }

    pub fn remove_room(&mut self, room_id: &str) {
        self.rooms.remove(room_id);
        self.room_order.retain(|id| id != room_id);
        self.messages.remove(room_id);
        self.typing.remove(room_id);
        self.presence.remove(room_id);
    }

    // ---------- Messages ----------

    /// Last contiguous `room_seq` applied for a room.
    pub fn last_seq(&self, room_id: &str) -> i64 {
        self.messages.get(room_id).map(|m| m.last_seq).unwrap_or(0)
    }

    /// Last `room_seq` the server reported for a room (from rooms listing,
    /// room events or explicit history metadata); 0 when unknown.
    pub fn room_last_seq(&self, room_id: &str) -> i64 {
        self.rooms.get(room_id).map(|r| r.last_seq).unwrap_or(0)
    }

    /// Replace a room's history from `GetHistory` and seed the contiguous
    /// watermark from the room's known `last_seq` (mutation sequence numbers
    /// consume `room_seq` without producing history rows).
    pub fn set_history(&mut self, room_id: &str, messages: Vec<proto::Message>) {
        let watermark = self.room_last_seq(room_id);
        self.set_history_at(room_id, messages, watermark);
    }

    /// Like [`Self::set_history`] with an explicit server watermark captured
    /// before the history request was issued.
    pub fn set_history_at(
        &mut self,
        room_id: &str,
        mut messages: Vec<proto::Message>,
        watermark: i64,
    ) {
        messages.sort_by_key(|m| m.room_seq);
        let mut cache = RoomMessages::default();
        for message in messages {
            if message.room_seq <= 0 {
                continue;
            }
            cache.by_id.insert(message.id.clone(), message.room_seq);
            cache.by_seq.insert(message.room_seq, message);
        }
        // Gaps in a history page are allowed (e.g. mutation seqs or
        // filtered pages); the watermark below covers them.
        while cache.by_seq.len() > self.limits.max_messages_per_room {
            let Some((&seq, _)) = cache.by_seq.iter().next() else {
                break;
            };
            if let Some(message) = cache.by_seq.remove(&seq) {
                cache.by_id.remove(&message.id);
            }
        }
        let max_cached = cache.by_seq.keys().next_back().copied().unwrap_or(0);
        cache.last_seq = watermark.max(max_cached);
        self.cache_clock = self.cache_clock.wrapping_add(1);
        cache.last_used = self.cache_clock;
        self.messages.insert(room_id.to_owned(), cache);
        self.enforce_room_cache_cap(room_id);
    }

    /// Snapshot one cached room for cold spill: `(last_seq, read_seq, messages)`.
    /// Returns `None` when the room has no in-memory message cache or is empty.
    pub fn room_snapshot(&self, room_id: &str) -> Option<(i64, i64, Vec<proto::Message>)> {
        let cache = self.messages.get(room_id)?;
        if cache.by_seq.is_empty() {
            return None;
        }
        Some((
            cache.last_seq,
            self.last_read_seq(room_id),
            cache.by_seq.values().cloned().collect(),
        ))
    }

    /// Drop one room's cached messages after it was spilled to disk.
    pub fn drop_cached_room(&mut self, room_id: &str) -> bool {
        self.messages.remove(room_id).is_some()
    }

    /// Restore a cold room snapshot into the bounded cache. Later network
    /// history uses the snapshot's watermark as its gap base.
    pub fn restore_cached_room(
        &mut self,
        room_id: &str,
        messages: impl IntoIterator<Item = proto::Message>,
        last_seq: i64,
        read_seq: i64,
    ) {
        self.fill_catch_up(room_id, messages, last_seq);
        self.set_last_read_seq(room_id, read_seq);
    }

    /// Messages in ascending `room_seq` order.
    pub fn messages(&self, room_id: &str) -> Vec<&proto::Message> {
        self.messages
            .get(room_id)
            .map(|m| m.by_seq.values().collect())
            .unwrap_or_default()
    }

    /// Number of loaded messages for a room (zero-allocation indexed virtual-row lookup).
    pub fn message_count(&self, room_id: &str) -> usize {
        self.messages
            .get(room_id)
            .map_or(0, |cache| cache.by_seq.len())
    }

    /// Borrow the `index`-th loaded message in ascending `room_seq` order without
    /// materializing the room's reference vector.
    pub fn message_at(&self, room_id: &str, index: usize) -> Option<&proto::Message> {
        self.messages.get(room_id)?.by_seq.values().nth(index)
    }

    pub fn message(&self, room_id: &str, message_id: &str) -> Option<&proto::Message> {
        let cache = self.messages.get(room_id)?;
        let seq = cache.by_id.get(message_id)?;
        cache.by_seq.get(seq)
    }
}

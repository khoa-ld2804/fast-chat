use crate::proto;

use super::helpers::{
    advance_contiguous, insert_message, insert_message_preserving_mine, mark_deleted,
};
use super::state::ChatStore;

impl ChatStore {
    /// Re-insert messages from `GetHistory` after a `StoreApply::Gap` and
    /// advance the contiguous watermark through newly present seqs.
    pub fn fill_gap(&mut self, room_id: &str, messages: impl IntoIterator<Item = proto::Message>) {
        self.fill_gap_until(room_id, messages, 0);
    }

    /// Ingest sorted `GetHistory(after_seq=last_seq)` rows for catch-up.
    ///
    /// GetHistory enumerates every message row above the cursor, so any
    /// `room_seq` skipped between consecutive rows (or between the cache
    /// watermark and the first row) is a non-message mutation seq that never
    /// appears in history. Advancing over those prevents repeated catch-ups
    /// from sticking behind an edit/reaction/delete sequence.
    pub fn fill_catch_up(
        &mut self,
        room_id: &str,
        messages: impl IntoIterator<Item = proto::Message>,
        watermark: i64,
    ) {
        let mut messages: Vec<proto::Message> = messages.into_iter().collect();
        messages.sort_by_key(|m| m.room_seq);
        let max_cached = {
            let cache = self.cache_mut(room_id);
            for mut message in messages {
                if message.room_seq <= 0 {
                    continue;
                }
                if message.room_id.is_empty() {
                    message.room_id = room_id.to_owned();
                }
                if message.room_seq <= cache.last_seq {
                    // Already covered by contiguous state; keep idempotent.
                    continue;
                }
                if message.room_seq > cache.last_seq + 1 {
                    // Missing seqs below this returned message row are mutation
                    // sequence numbers (GetHistory returns all message rows).
                    cache.last_seq = message.room_seq - 1;
                }
                insert_message(cache, message);
                advance_contiguous(cache);
            }
            if watermark > cache.last_seq {
                cache.last_seq = watermark;
                advance_contiguous(cache);
            }
            cache.by_seq.keys().next_back().copied().unwrap_or(0)
        };
        self.finish_cache(room_id);
        if let Some(room) = self.rooms.get_mut(room_id) {
            room.last_seq = room.last_seq.max(watermark).max(max_cached);
        }
    }

    /// Gap fill with a known server watermark (`room.last_seq` captured when
    /// catch-up started). Missing seqs at or below the watermark are non-
    /// message mutations (edit/reaction/pin/delete) that `GetHistory` never
    /// returns, so once the caller confirms more pages are exhausted the
    /// watermark may safely advance over them.
    pub fn fill_gap_until(
        &mut self,
        room_id: &str,
        messages: impl IntoIterator<Item = proto::Message>,
        watermark: i64,
    ) {
        let max_cached = {
            let cache = self.cache_mut(room_id);
            for mut message in messages {
                if message.room_seq <= 0 {
                    continue;
                }
                if message.room_id.is_empty() {
                    message.room_id = room_id.to_owned();
                }
                if cache.by_id.contains_key(&message.id) {
                    continue;
                }
                insert_message(cache, message);
            }
            // Advance contiguous watermark only through present seqs.
            advance_contiguous(cache);
            if watermark > cache.last_seq {
                cache.last_seq = watermark;
                advance_contiguous(cache);
            }
            cache.by_seq.keys().next_back().copied().unwrap_or(0)
        };
        self.finish_cache(room_id);
        if let Some(room) = self.rooms.get_mut(room_id) {
            room.last_seq = room.last_seq.max(watermark).max(max_cached);
        }
    }

    /// Advance the room watermark to `seq` after a completed catch-up whose
    /// `GetHistory` pages returned every message row above the old watermark.
    /// Any missing seqs below `seq` were non-message mutation sequence
    /// numbers, so they must not leave the cache wedged behind live events.
    pub fn advance_watermark(&mut self, room_id: &str, seq: i64) {
        if seq <= 0 {
            return;
        }
        {
            let cache = self.cache_mut(room_id);
            if seq > cache.last_seq {
                cache.last_seq = seq;
                advance_contiguous(cache);
            }
        }
        self.finish_cache(room_id);
        if let Some(room) = self.rooms.get_mut(room_id) {
            room.last_seq = room.last_seq.max(seq);
        }
    }

    /// Apply one broadcast event payload idempotently (no sequence gating).
    /// Used to replay events that were buffered across a gap after catch-up
    /// history has already covered their `room_seq` (history never carries
    /// mutation rows, so the live snapshot is the only source for them).
    pub fn apply_broadcast_snapshot(&mut self, event: &proto::RoomEvent) {
        if event.room_id.is_empty() {
            return;
        }
        match &event.payload {
            Some(proto::room_event::Payload::Message(message)) => {
                let mut message = message.clone();
                if message.room_id.is_empty() {
                    message.room_id = event.room_id.clone();
                }
                if message.room_seq <= 0 {
                    return;
                }
                let max_cached = {
                    let cache = self.cache_mut(&event.room_id);
                    insert_message_preserving_mine(cache, message);
                    cache.by_seq.keys().next_back().copied().unwrap_or(0)
                };
                self.finish_cache(&event.room_id);
                if let Some(room) = self.rooms.get_mut(&event.room_id) {
                    room.last_seq = room.last_seq.max(event.room_seq).max(max_cached);
                }
            }
            Some(proto::room_event::Payload::Deleted(deleted)) => {
                let cache = self.cache_mut(&event.room_id);
                mark_deleted(cache, deleted);
            }
            Some(proto::room_event::Payload::Room(room)) => {
                if room.id.is_empty() {
                    let mut room = room.clone();
                    room.id = event.room_id.clone();
                    self.upsert_room(room);
                } else {
                    self.upsert_room(room.clone());
                }
            }
            _ => {}
        }
    }

    /// Record that the server has reached at least `seq` for a room (live
    /// event observed across a gap, or a server-reported watermark).
    pub fn note_room_seq(&mut self, room_id: &str, seq: i64) {
        if let Some(room) = self.rooms.get_mut(room_id) {
            room.last_seq = room.last_seq.max(seq);
        }
    }
}

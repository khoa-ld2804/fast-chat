use std::collections::{BTreeMap, HashMap, VecDeque};

use crate::proto;
use crate::realtime::RealtimeEvent;

use super::helpers::{channel_for_event, event_approx_bytes, trim_room_cache};
use super::types::{PendingSend, StoreLimits};

/// Per-room message cache.
#[derive(Debug, Default)]
pub(super) struct RoomMessages {
    /// Highest contiguous applied room_seq.
    pub(super) last_seq: i64,
    pub(super) by_seq: BTreeMap<i64, proto::Message>,
    pub(super) by_id: HashMap<String, i64>,
    /// Monotonic LRU stamp (touched on cache reads/writes).
    pub(super) last_used: u64,
}

#[derive(Debug)]
pub(super) struct LoggedEvent {
    pub(super) channel: String,
    pub(super) event: RealtimeEvent,
    pub(super) bytes: usize,
}

/// In-memory app state for the native client foundation.
///
/// Persistence hooks can wrap or mirror this later; the methods are sync and
/// allocation-cheap for UI reads.
#[derive(Debug, Default)]
pub struct ChatStore {
    pub me: Option<proto::User>,
    pub(super) rooms: BTreeMap<String, proto::Room>,
    pub(super) room_order: Vec<String>,
    pub(super) messages: HashMap<String, RoomMessages>,
    pub(super) cache_clock: u64,
    pub(super) limits: StoreLimits,
    pub(super) pending: BTreeMap<String, PendingSend>,
    pub(super) read_state: HashMap<String, i64>,
    pub(super) typing: HashMap<String, HashMap<String, i64>>,
    pub(super) presence: HashMap<String, Vec<String>>,
    pub(super) session_revoked: Option<proto::SessionRevoked>,
    pub(super) notifications_unread: u32,
    pub(super) latest_notification: Option<proto::Notification>,
    pub(super) project_access: HashMap<String, proto::ProjectAccessChanged>,
    pub(super) event_log: VecDeque<LoggedEvent>,
    pub(super) event_log_bytes: usize,
}

impl ChatStore {
    pub fn new() -> Self {
        Self::with_limits(StoreLimits::default())
    }

    /// Create a store with explicit cache/log bounds.
    pub fn with_limits(mut limits: StoreLimits) -> Self {
        limits.max_cached_rooms = limits.max_cached_rooms.max(1);
        limits.max_messages_per_room = limits.max_messages_per_room.max(1);
        Self {
            limits,
            ..Default::default()
        }
    }

    /// Active cache/log bounds.
    pub fn limits(&self) -> &StoreLimits {
        &self.limits
    }

    pub fn set_me(&mut self, user: proto::User) {
        self.me = Some(user);
    }

    pub fn clear(&mut self) {
        *self = Self::with_limits(self.limits.clone());
    }

    /// Borrow a room cache, marking it most-recently used.
    pub(super) fn cache_mut(&mut self, room_id: &str) -> &mut RoomMessages {
        self.cache_clock = self.cache_clock.wrapping_add(1);
        let stamp = self.cache_clock;
        let max_messages = self.limits.max_messages_per_room;
        let cache = self.messages.entry(room_id.to_owned()).or_default();
        cache.last_used = stamp;
        trim_room_cache(cache, max_messages);
        cache
    }

    pub(super) fn finish_cache(&mut self, room_id: &str) {
        let max_messages = self.limits.max_messages_per_room;
        if let Some(cache) = self.messages.get_mut(room_id) {
            trim_room_cache(cache, max_messages);
        }
        self.enforce_room_cache_cap(room_id);
    }

    /// Evict least-recently-used room caches beyond the configured room cap.
    pub(super) fn enforce_room_cache_cap(&mut self, keep_room: &str) {
        while self.messages.len() > self.limits.max_cached_rooms {
            let victim = self
                .messages
                .iter()
                .filter(|(room_id, _)| room_id.as_str() != keep_room)
                .min_by_key(|(_, cache)| cache.last_used)
                .map(|(room_id, _)| room_id.clone());
            let Some(victim) = victim else {
                break;
            };
            self.messages.remove(&victim);
        }
    }

    pub(super) fn log_event(&mut self, event: &RealtimeEvent) {
        let channel = channel_for_event(event);
        let bytes = event_approx_bytes(&channel, event);
        self.event_log.push_back(LoggedEvent {
            channel,
            event: event.clone(),
            bytes,
        });
        self.event_log_bytes = self.event_log_bytes.saturating_add(bytes);
        while self.event_log.len() > self.limits.max_event_log
            || self.event_log_bytes > self.limits.max_event_log_bytes
        {
            let Some(evicted) = self.event_log.pop_front() else {
                break;
            };
            self.event_log_bytes = self.event_log_bytes.saturating_sub(evicted.bytes);
        }
    }
}

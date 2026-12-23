/// Outgoing message not yet acknowledged by `SendMessage`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingSend {
    pub client_message_id: String,
    pub room_id: String,
    pub text: String,
    pub reply_to_message_id: String,
    pub attachment_ids: Vec<String>,
    pub attempts: u32,
    pub last_error: Option<String>,
}

/// Result of applying an event to the store.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreApply {
    /// Event applied in order.
    Applied,
    /// Duplicate/old sequence ignored.
    Duplicate,
    /// Sequence gap: caller must run RPC catch-up before applying.
    Gap {
        expected_seq: i64,
        received_seq: i64,
    },
    /// Event does not mutate durable room state (typing/presence/user).
    Ignored,
}

/// Bounds for in-memory caches owned by [`ChatStore`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoreLimits {
    /// Maximum rooms whose message history stays cached (LRU eviction).
    pub max_cached_rooms: usize,
    /// Maximum messages retained per room (oldest `room_seq` evicted first).
    pub max_messages_per_room: usize,
    /// Maximum entries retained in the applied-event log.
    pub max_event_log: usize,
    /// Approximate byte budget for the applied-event log.
    pub max_event_log_bytes: usize,
}

impl Default for StoreLimits {
    fn default() -> Self {
        Self {
            max_cached_rooms: 32,
            max_messages_per_room: 200,
            max_event_log: 200,
            max_event_log_bytes: 256 * 1024,
        }
    }
}

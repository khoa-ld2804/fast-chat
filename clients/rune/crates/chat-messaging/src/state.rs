//! Deterministic messaging reducer: actions -> state + effects.
//!
//! The reducer owns the shared [`ChatStore`] (rooms, messages, pending sends,
//! read/typing/presence state) plus messaging-specific UI state (workspaces,
//! lazy-history pagination, composer/edit/reply drafts, upload chips, roles,
//! attachment URL overrides). It performs no I/O; async RPC/upload/realtime
//! execution lives in [`crate::service`] / [`crate::realtime`].

use std::collections::{HashMap, HashSet, VecDeque};

use chat_core::proto;
use chat_core::realtime::{RealtimeEvent, RealtimeUpdate};
use chat_core::store::{ChatStore, PendingSend};
use chat_platform::PickedFile;
use rune::TextEdit;

use crate::limits::{
    MAX_ATTACHMENTS_PER_MESSAGE, TYPING_SEND_INTERVAL_MS, TYPING_TTL_MS, infer_message_kind,
    validate_create_room, validate_emoji, validate_message_body,
};
use crate::upload::{UploadError, UploadItem, UploadStage};

mod accessors;
mod action;
mod helpers;
mod realtime;
mod reduce;
mod reduce_messages;
mod types;

pub use action::{Action, Effect};
pub use types::{ConnectionPhase, HistoryState, MessagingError, error_text};

/// Messaging screen state (owned by the app shell / integration layer).
pub struct MessagingState {
    pub store: ChatStore,
    pub connection: ConnectionPhase,
    pub workspaces: Vec<proto::Workspace>,
    pub active_workspace_id: Option<String>,
    pub rooms_loaded: bool,
    /// Known users keyed by id (self from `GetMe`; extendable by callers).
    pub users: HashMap<String, proto::User>,
    /// Inline "new room" form state (group / DM creation).
    pub show_create_room: bool,
    pub create_kind: proto::RoomKind,
    pub create_name: TextEdit,
    pub create_members: TextEdit,
    /// Known room members keyed `room_id -> user_id -> member`.
    pub room_members: HashMap<String, HashMap<String, proto::RoomMember>>,
    pub history: HashMap<String, HistoryState>,
    pub selected_room_id: Option<String>,
    /// Composer bound to Rune `text_input` via `.on_edit`.
    pub composer: TextEdit,
    /// Inline edit field bound to Rune `text_input`.
    pub edit_text: TextEdit,
    pub edit_target: Option<String>,
    pub reply_to: Option<String>,
    pub drafts: HashMap<String, String>,
    pub uploads: Vec<UploadItem>,
    /// Fresh presigned download URLs keyed by attachment id.
    pub attachment_urls: HashMap<String, String>,
    pub last_error: Option<MessagingError>,
    /// Transient notice (rejected files, etc.).
    pub notice: Option<String>,
    pub now_ms: i64,
    /// Timestamp of the local typing signal currently active.
    pub local_typing: Option<(String, i64)>,
    pub(super) last_typing_sent: HashMap<String, i64>,
    pub(super) last_mark_read_sent: HashMap<String, i64>,
    pub(super) pending_kinds: HashMap<String, proto::MessageKind>,
    pub(super) sending: HashSet<String>,
    pub(super) send_errors: HashMap<String, MessagingError>,
    pub(super) pending_effects: VecDeque<Effect>,
    pub(super) next_local_seq: u64,
}

impl Default for MessagingState {
    fn default() -> Self {
        Self::new()
    }
}

impl MessagingState {
    pub fn new() -> Self {
        Self::from_store(ChatStore::new())
    }

    pub fn from_store(store: ChatStore) -> Self {
        Self {
            store,
            connection: ConnectionPhase::Offline,
            workspaces: Vec::new(),
            active_workspace_id: None,
            rooms_loaded: false,
            users: HashMap::new(),
            show_create_room: false,
            create_kind: proto::RoomKind::Group,
            create_name: TextEdit::new(""),
            create_members: TextEdit::new(""),
            room_members: HashMap::new(),
            history: HashMap::new(),
            selected_room_id: None,
            composer: TextEdit::new(""),
            edit_text: TextEdit::new(""),
            edit_target: None,
            reply_to: None,
            drafts: HashMap::new(),
            uploads: Vec::new(),
            attachment_urls: HashMap::new(),
            last_error: None,
            notice: None,
            now_ms: 0,
            local_typing: None,
            last_typing_sent: HashMap::new(),
            last_mark_read_sent: HashMap::new(),
            pending_kinds: HashMap::new(),
            sending: HashSet::new(),
            send_errors: HashMap::new(),
            pending_effects: VecDeque::new(),
            next_local_seq: 1,
        }
    }

    // ---------- Effect plumbing ----------

    pub fn take_effects(&mut self) -> Vec<Effect> {
        self.pending_effects.drain(..).collect()
    }

    pub fn has_pending_effects(&self) -> bool {
        !self.pending_effects.is_empty()
    }

    /// Clone of the currently queued effects (without draining them).
    pub fn pending_effects_snapshot(&self) -> Vec<Effect> {
        self.pending_effects.iter().cloned().collect()
    }

    fn push_effect(&mut self, effect: Effect) {
        self.pending_effects.push_back(effect);
    }

    pub fn dispatch(&mut self, action: Action) {
        self.reduce(action);
    }

    /// Queue a UI effect captured by an async executor (preserves order).
    pub fn dispatch_effect(&mut self, effect: Effect) {
        self.push_effect(effect);
    }
}

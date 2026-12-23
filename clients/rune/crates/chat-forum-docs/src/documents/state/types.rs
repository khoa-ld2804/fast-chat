//! Document state model, actions, effects and autosave policy.

use std::time::Duration;

use rune::TextEdit;

use crate::error::DomainError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocumentMode {
    Read,
    Edit,
    Preview,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocumentSaveStatus {
    Idle,
    Pending,
    Saved,
    Error,
    Conflict,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentPendingSave {
    pub base_revision: i64,
    pub title: String,
    pub body_markdown: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentInitOptions {
    pub mode: DocumentMode,
    pub can_edit: bool,
    pub updated_at_label: Option<String>,
}

impl Default for DocumentInitOptions {
    fn default() -> Self {
        Self {
            mode: DocumentMode::Read,
            can_edit: true,
            updated_at_label: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct DocumentState {
    pub loading: bool,
    pub loaded: bool,
    pub room_id: String,
    /// Last saved snapshot (server truth).
    pub title: String,
    pub body_markdown: String,
    pub revision: i64,
    pub updated_by: String,
    pub updated_at: Option<prost_types::Timestamp>,
    pub updated_at_label: Option<String>,
    /// Drafts (kept in sync from text edits before any save/selector check).
    pub draft_title: String,
    pub draft_body_markdown: String,
    pub mode: DocumentMode,
    pub dirty: bool,
    pub saving: bool,
    pub status: DocumentSaveStatus,
    pub error: Option<DomainError>,
    pub can_edit: bool,
    pub pending: Option<DocumentPendingSave>,
    pub title_edit: TextEdit,
    pub body_edit: TextEdit,
    /// Optional debounce autosave (disabled by default to match web explicit save).
    pub autosave_enabled: bool,
    pub autosave_delay_ms: u64,
    pub autosave_dirty_since_ms: Option<u64>,
    /// Last edit timestamp supplied by the host clock (ms); arms autosave.
    pub edit_clock_ms: u64,
    /// Monotonic save request token; stale responses are ignored.
    pub save_generation: u64,
    /// Generation of the currently in-flight save, if any.
    pub pending_save_generation: Option<u64>,
    /// Dirty Cancel waits for explicit discard confirmation.
    pub confirm_cancel: bool,
    /// Insecure link awaiting explicit confirmation in the view.
    pub pending_link: Option<crate::links::PendingLink>,
    /// Dirty reload waits for explicit discard confirmation.
    pub confirm_reload: bool,
    /// Last effect emitted by `dispatch`, for async controllers to pick up.
    pub pending_effect: Option<DocumentEffect>,
}

impl Default for DocumentState {
    fn default() -> Self {
        Self::new("")
    }
}

/// UI action surface for documents.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DocumentAction {
    SetMode(DocumentMode),
    TitleChanged(String),
    BodyChanged(String),
    Save,
    ReloadLatest,
    ConfirmReload,
    Cancel,
    ConfirmCancel,
    DismissConfirm,
    DismissError,
    AutosaveTick { now_ms: u64 },
}

/// RPC effect emitted by [`DocumentState::dispatch`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DocumentEffect {
    GetDocument {
        room_id: String,
    },
    UpdateDocument {
        room_id: String,
        base_revision: i64,
        title: String,
        body_markdown: String,
    },
}

/// Optional debounce policy helper for callers that run a timer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AutosavePolicy {
    pub enabled: bool,
    pub delay: Duration,
}

impl Default for AutosavePolicy {
    fn default() -> Self {
        Self {
            enabled: false,
            delay: Duration::from_millis(1500),
        }
    }
}

impl AutosavePolicy {
    pub fn apply_to(self, state: &mut DocumentState) {
        state.autosave_enabled = self.enabled;
        state.autosave_delay_ms = self.delay.as_millis().min(u64::MAX as u128) as u64;
    }
}

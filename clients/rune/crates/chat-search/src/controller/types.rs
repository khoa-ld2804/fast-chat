//! Controller types: limits, actions/effects, backend phases and state struct.

use chat_core::proto;
use rune::TextEdit;

use crate::error::SearchError;
use crate::local::SearchIndex;
use crate::model::{
    DEFAULT_LIMIT, GlobalSearchScope, JumpTarget, SearchDocument, SearchFilter, SearchHit,
    SearchMode, SearchPage,
};
use crate::query::SearchRequest;

/// Default page size requested by the controller (contract default 25,
/// override with `SetLimit`).
pub const DEFAULT_CONTROLLER_LIMIT: u32 = DEFAULT_LIMIT;

/// Result of dispatching an action or programmatically driving the controller.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SearchEffect {
    /// Execute `request` and dispatch `Action::BackendResult { generation, result }`.
    Request {
        generation: u64,
        request: SearchRequest,
        /// True when appending a page (hits are merged into the current page).
        append: bool,
    },
    /// Supersede/cancel an in-flight request generation.
    Cancel { generation: u64 },
    /// Selected result's navigation target (close overlay / open room / jump).
    Jump(JumpTarget),
    /// Overlay closed (Escape, close button, or integration close action).
    Closed,
}

/// Every state transition the search UI can request.
#[derive(Debug, Clone, PartialEq)]
pub enum SearchAction {
    Open,
    Close,
    SetQuery(String),
    SetScope(GlobalSearchScope),
    SetMode(SearchMode),
    /// Open or close the match-mode dropdown menu.
    SetModeMenuOpen(bool),
    SetRoomFilter(Option<String>),
    SetAuthorFilter(Option<String>),
    SetDateRange {
        after_ms: Option<i64>,
        before_ms: Option<i64>,
    },
    SetHasAttachment(bool),
    SetWorkspace(Option<String>),
    ClearFilters,
    SetLimit(u32),
    /// Re-request the backend for the current query and recompute local ranks.
    Refresh,
    LoadMore,
    /// Directly set the highlighted row (`None` = first row).
    SetActive(Option<usize>),
    /// Move the highlighted row by `delta`, wrapping around results.
    MoveActive(i32),
    /// Activate the currently highlighted result.
    Activate,
    /// Activate a specific scoped result index.
    ActivateResult(usize),
    PickRecent(String),
    RemoveRecent(String),
    RecordRecent,
    ClearRecent,
    /// Hydrate recent searches from persisted storage.
    SetRecent(Vec<String>),
    /// Replace the local corpus (rooms/messages/attachments/users snapshot).
    SetCorpus {
        documents: Vec<SearchDocument>,
        users: Vec<proto::User>,
    },
    /// Deliver the outcome of a `SearchEffect::Request` generation.
    BackendResult {
        generation: u64,
        result: Result<SearchPage, SearchError>,
    },
    /// Update the clock used for relative time labels.
    SetNowMs(i64),
}

#[derive(Debug, Clone)]
pub(super) enum BackendPhase {
    Pending,
    Ready {
        hits: Vec<SearchHit>,
        next_cursor: String,
        took_ms: u32,
    },
    LoadingMore {
        hits: Vec<SearchHit>,
        next_cursor: String,
        took_ms: u32,
    },
    Failed(SearchError),
}

#[derive(Debug, Clone)]
pub(super) struct BackendState {
    pub(super) query: String,
    pub(super) generation: u64,
    pub(super) phase: BackendPhase,
}

/// Complete search state for the native client.
///
/// Owns the query text field state (`TextEdit`) as well as domain state so a
/// single `view` function can bind the input directly.
pub struct SearchState {
    pub(super) open: bool,
    pub(super) query: String,
    pub(super) query_edit: TextEdit,
    pub(super) scope: GlobalSearchScope,
    pub(super) mode: SearchMode,
    pub(super) mode_menu_open: bool,
    pub(super) filter: SearchFilter,
    pub(super) limit: u32,
    pub(super) local_index: SearchIndex,
    pub(super) users: Vec<proto::User>,
    pub(super) recent: Vec<String>,
    pub(super) active: usize,
    pub(super) request_generation: u64,
    pub(super) backend: Option<BackendState>,
    pub(super) validation_error: Option<SearchError>,
    pub(super) load_more_error: Option<SearchError>,
    pub(super) now_ms: i64,
    pub(super) effects: Vec<SearchEffect>,
    pub(super) stale_results_ignored: u64,
}

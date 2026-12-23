//! SearchState construction, read accessors and result derivation.

use std::time::{SystemTime, UNIX_EPOCH};

use chat_core::proto;
use rune::TextEdit;

use crate::error::SearchError;
use crate::local::{
    LocalSearchOptions, build_search_index, filter_by_scope, scope_counts,
    search_index_with_fallback,
};
use crate::merge::merge_results;
use crate::model::{
    GlobalSearchScope, ScopeCounts, SearchDocument, SearchFilter, SearchHit, SearchMode,
    SearchResult,
};
use crate::query::parse_query;
use crate::recent::{RECENT_SEARCHES_LIMIT, add_recent_search, normalize_recent_query};
use crate::text::tokenize_query;

use super::types::{BackendPhase, DEFAULT_CONTROLLER_LIMIT, SearchEffect, SearchState};

impl Default for SearchState {
    fn default() -> Self {
        Self::empty()
    }
}

impl SearchState {
    /// Build state around an already-collected local corpus (normally
    /// [`crate::local::documents_from_store`]).
    pub fn new(
        documents: impl IntoIterator<Item = SearchDocument>,
        users: Vec<proto::User>,
    ) -> Self {
        Self {
            open: false,
            query: String::new(),
            query_edit: TextEdit::new(""),
            scope: GlobalSearchScope::All,
            mode: SearchMode::All,
            mode_menu_open: false,
            filter: SearchFilter::default(),
            limit: DEFAULT_CONTROLLER_LIMIT,
            local_index: build_search_index(documents),
            users,
            recent: Vec::new(),
            active: 0,
            request_generation: 0,
            backend: None,
            validation_error: None,
            load_more_error: None,
            now_ms: now_millis(),
            effects: Vec::new(),
            stale_results_ignored: 0,
        }
    }

    pub fn empty() -> Self {
        Self::new(Vec::new(), Vec::new())
    }

    pub fn with_now_ms(mut self, now_ms: i64) -> Self {
        self.now_ms = now_ms;
        self
    }

    pub fn with_open(mut self, open: bool) -> Self {
        self.open = open;
        self
    }

    // ---------- read accessors ----------

    pub fn is_open(&self) -> bool {
        self.open
    }

    pub fn query(&self) -> &str {
        &self.query
    }

    pub fn trimmed_query(&self) -> &str {
        self.query.trim()
    }

    pub fn query_edit(&self) -> &TextEdit {
        &self.query_edit
    }

    pub fn query_edit_mut(&mut self) -> &mut TextEdit {
        &mut self.query_edit
    }

    /// Ensure the `TextEdit` matches the domain query after programmatic
    /// state changes; call from integration when editing state externally.
    pub fn sync_query_edit(&mut self) {
        if self.query_edit.text != self.query {
            self.query_edit.replace_text(self.query.clone());
        }
    }

    pub fn scope(&self) -> GlobalSearchScope {
        self.scope
    }

    pub fn mode(&self) -> SearchMode {
        self.mode
    }

    pub fn mode_menu_open(&self) -> bool {
        self.mode_menu_open
    }

    pub fn filter(&self) -> &SearchFilter {
        &self.filter
    }

    pub fn limit(&self) -> u32 {
        self.limit
    }

    pub fn now_ms(&self) -> i64 {
        self.now_ms
    }

    pub fn recent_searches(&self) -> &[String] {
        &self.recent
    }

    pub fn validation_error(&self) -> Option<&SearchError> {
        self.validation_error.as_ref()
    }

    pub fn backend_error(&self) -> Option<&SearchError> {
        match self.backend.as_ref().map(|b| &b.phase) {
            Some(BackendPhase::Failed(err)) if self.backend_query_current() => Some(err),
            _ => None,
        }
    }

    pub fn load_more_error(&self) -> Option<&SearchError> {
        self.load_more_error.as_ref()
    }

    pub fn is_loading(&self) -> bool {
        matches!(
            self.backend.as_ref().map(|b| &b.phase),
            Some(BackendPhase::Pending | BackendPhase::LoadingMore { .. })
        )
    }

    /// True while the active query is showing local fallback results because
    /// the last backend attempt failed.
    pub fn is_fallback(&self) -> bool {
        self.backend_query_current()
            && matches!(
                self.backend.as_ref().map(|b| &b.phase),
                Some(BackendPhase::Failed(_))
            )
    }

    pub fn has_more(&self) -> bool {
        self.backend_query_current()
            && matches!(
                self.backend.as_ref().map(|b| &b.phase),
                Some(BackendPhase::Ready { next_cursor, .. }) if !next_cursor.is_empty()
            )
    }

    pub fn took_ms(&self) -> Option<u32> {
        if !self.backend_query_current() {
            return None;
        }
        match self.backend.as_ref().map(|b| &b.phase) {
            Some(
                BackendPhase::Ready { took_ms, .. } | BackendPhase::LoadingMore { took_ms, .. },
            ) => Some(*took_ms),
            _ => None,
        }
    }

    pub fn active_index(&self) -> usize {
        let len = self.results().len();
        if len == 0 {
            0
        } else {
            self.active.min(len - 1)
        }
    }

    pub fn stale_results_ignored(&self) -> u64 {
        self.stale_results_ignored
    }

    pub fn request_generation(&self) -> u64 {
        self.request_generation
    }

    pub fn terms(&self) -> Vec<String> {
        tokenize_query(&self.query)
    }

    fn backend_query_current(&self) -> bool {
        self.backend
            .as_ref()
            .is_some_and(|b| !self.query.trim().is_empty() && b.query == self.query.trim())
    }

    /// Number of active extended filters (for filter chips/badges).
    pub fn active_filter_count(&self) -> usize {
        usize::from(self.filter.room_id.is_some())
            + usize::from(self.filter.author_id.is_some())
            + usize::from(self.filter.after_ms.is_some() || self.filter.before_ms.is_some())
            + usize::from(self.filter.has_attachment)
            + usize::from(self.filter.workspace_id.is_some())
    }

    /// Unscoped local results for the current query (strict mode, all kinds).
    fn local_results(&self) -> Vec<SearchResult> {
        if self.query.trim().is_empty() {
            return Vec::new();
        }
        let options = LocalSearchOptions {
            mode: self.mode,
            scope: GlobalSearchScope::All,
            filter: self.filter.clone(),
            limit: Some(self.limit.max(1) as usize),
            now_ms: self.now_ms,
        };
        search_index_with_fallback(&self.local_index, &self.query, &options)
    }

    fn current_page_hits(&self) -> Option<&[SearchHit]> {
        if !self.backend_query_current() {
            return None;
        }
        match self.backend.as_ref().map(|b| &b.phase) {
            Some(BackendPhase::Ready { hits, .. } | BackendPhase::LoadingMore { hits, .. }) => {
                Some(hits.as_slice())
            }
            _ => None,
        }
    }

    /// Unscoped ranked results. While the backend has no current result
    /// (in-flight or failed) this is the local corpus result set; when a
    /// backend page is current, server hits lead and local non-message rows
    /// are appended/deduped (web merge parity).
    pub fn all_results(&self) -> Vec<SearchResult> {
        if !self.query.trim().is_empty() && crate::query::validate_query(&self.query).is_err() {
            return Vec::new();
        }
        let local = self.local_results();
        if let Some(hits) = self.current_page_hits() {
            let terms = self.terms();
            merge_results(hits, local, &self.users, &terms, self.now_ms)
        } else {
            local
        }
    }

    /// Ranked results filtered to the active scope.
    pub fn results(&self) -> Vec<SearchResult> {
        filter_by_scope(&self.all_results(), self.scope, |r| r.kind)
    }

    /// Per-scope counts computed from the unscoped result list.
    pub fn scope_counts(&self) -> ScopeCounts {
        scope_counts(&self.all_results())
    }

    /// Parsed clauses for the current query (useful to integrations/tests).
    pub fn parsed_query(&self) -> crate::query::ParsedQuery {
        parse_query(&self.query)
    }

    // ---------- effects ----------

    pub fn has_pending_effects(&self) -> bool {
        !self.effects.is_empty()
    }

    pub fn take_effects(&mut self) -> Vec<SearchEffect> {
        std::mem::take(&mut self.effects)
    }

    pub(super) fn emit(&mut self, effect: SearchEffect) {
        self.effects.push(effect);
    }

    pub(super) fn record_current_recent(&mut self) {
        let value = normalize_recent_query(&self.query);
        if value.is_empty() {
            return;
        }
        self.recent = add_recent_search(&self.recent, &value, RECENT_SEARCHES_LIMIT);
    }
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

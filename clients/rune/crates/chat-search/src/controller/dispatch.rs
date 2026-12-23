//! SearchAction dispatch and result activation.

use crate::local::build_search_index;
use crate::model::{GlobalSearchScope, JumpTarget, SearchFilter};
use crate::recent::{
    RECENT_SEARCHES_LIMIT, add_recent_search, normalize_recent_list, normalize_recent_query,
    remove_recent_search,
};

use super::types::{SearchAction, SearchEffect, SearchState};

impl SearchState {
    fn activate_index(&mut self, index: usize) {
        let results = self.results();
        let Some(result) = results.get(index).cloned() else {
            return;
        };
        self.record_current_recent();
        self.open = false;
        self.cancel_inflight();
        self.emit(SearchEffect::Jump(JumpTarget {
            room_id: result.room_id,
            message_id: result.message_id,
            result_id: result.id,
        }));
    }

    /// Apply one action; inspect [`Self::take_effects`] afterward for backend
    /// requests, cancellations, jumps and close notifications.
    pub fn dispatch(&mut self, action: SearchAction) {
        match action {
            SearchAction::Open => {
                self.open = true;
                self.mode_menu_open = false;
                if !self.query.trim().is_empty() && self.backend.is_none() {
                    self.start_search(false);
                }
            }
            SearchAction::Close => {
                let was_open = self.open;
                self.open = false;
                self.mode_menu_open = false;
                self.cancel_inflight();
                if was_open {
                    self.emit(SearchEffect::Closed);
                }
            }
            SearchAction::SetQuery(raw) => {
                if raw == self.query {
                    self.sync_query_edit();
                    return;
                }
                self.query = raw;
                self.sync_query_edit();
                self.active = 0;
                self.start_search(false);
            }
            SearchAction::SetScope(scope) => {
                if scope != self.scope {
                    self.scope = scope;
                    self.active = 0;
                }
            }
            SearchAction::SetMode(mode) => {
                self.mode_menu_open = false;
                if mode != self.mode {
                    self.mode = mode;
                    self.active = 0;
                }
            }
            SearchAction::SetModeMenuOpen(open) => {
                self.mode_menu_open = open && self.open;
            }
            SearchAction::SetRoomFilter(room) => {
                let room = Self::ensure_filter(room);
                if room != self.filter.room_id {
                    self.filter.room_id = room;
                    self.apply_filter_change();
                }
            }
            SearchAction::SetAuthorFilter(author) => {
                let author = Self::ensure_filter(author);
                if author != self.filter.author_id {
                    self.filter.author_id = author;
                    self.apply_filter_change();
                }
            }
            SearchAction::SetDateRange {
                after_ms,
                before_ms,
            } => {
                if after_ms != self.filter.after_ms || before_ms != self.filter.before_ms {
                    self.filter.after_ms = after_ms;
                    self.filter.before_ms = before_ms;
                    self.apply_filter_change();
                }
            }
            SearchAction::SetHasAttachment(on) => {
                if on != self.filter.has_attachment {
                    self.filter.has_attachment = on;
                    self.apply_filter_change();
                }
            }
            SearchAction::SetWorkspace(workspace) => {
                let workspace = Self::ensure_filter(workspace);
                if workspace != self.filter.workspace_id {
                    self.filter.workspace_id = workspace;
                    self.apply_filter_change();
                }
            }
            SearchAction::ClearFilters => {
                if self.filter != SearchFilter::default() {
                    self.filter = SearchFilter::default();
                    self.apply_filter_change();
                }
            }
            SearchAction::SetLimit(limit) => {
                let effective = match crate::query::validate_limit(limit) {
                    Ok(value) => value,
                    Err(err) => {
                        self.validation_error = Some(err);
                        return;
                    }
                };
                if effective != self.limit {
                    self.limit = effective;
                    self.validation_error = None;
                    self.load_more_error = None;
                    if !self.query.trim().is_empty() {
                        self.start_search(false);
                    }
                }
            }
            SearchAction::Refresh => {
                if !self.query.trim().is_empty() {
                    self.start_search(false);
                }
            }
            SearchAction::LoadMore => {
                if self.query.trim().is_empty() || self.is_loading() {
                    return;
                }
                self.start_search(true);
            }
            SearchAction::SetActive(index) => {
                let len = self.results().len();
                self.active = match index {
                    Some(index) if len > 0 => index.min(len - 1),
                    _ => 0,
                };
            }
            SearchAction::MoveActive(delta) => {
                let len = self.results().len();
                if len == 0 {
                    self.active = 0;
                } else {
                    let next = (self.active as i64 + i64::from(delta)).rem_euclid(len as i64);
                    self.active = next as usize;
                }
            }
            SearchAction::Activate => {
                let index = self.active_index();
                self.activate_index(index);
            }
            SearchAction::ActivateResult(index) => {
                self.activate_index(index);
            }
            SearchAction::PickRecent(query) => {
                let value = normalize_recent_query(&query);
                if value.is_empty() {
                    return;
                }
                self.recent = add_recent_search(&self.recent, &value, RECENT_SEARCHES_LIMIT);
                self.query = value;
                self.sync_query_edit();
                self.scope = GlobalSearchScope::All;
                self.active = 0;
                self.start_search(false);
            }
            SearchAction::RemoveRecent(query) => {
                self.recent = remove_recent_search(&self.recent, &query);
            }
            SearchAction::RecordRecent => {
                self.record_current_recent();
            }
            SearchAction::ClearRecent => {
                self.recent.clear();
            }
            SearchAction::SetRecent(items) => {
                self.recent = normalize_recent_list(&items, RECENT_SEARCHES_LIMIT);
            }
            SearchAction::SetCorpus { documents, users } => {
                self.local_index = build_search_index(documents);
                self.users = users;
            }
            SearchAction::SetNowMs(now_ms) => {
                self.now_ms = now_ms;
            }
            SearchAction::BackendResult { generation, result } => {
                self.handle_backend_result(generation, result);
            }
        }
    }
}

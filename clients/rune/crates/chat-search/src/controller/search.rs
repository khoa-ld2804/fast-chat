//! Request scheduling, cancellation and filter-change restarts.

use crate::model::GlobalSearchScope;
use crate::query::SearchRequest;

use super::types::{BackendPhase, BackendState, SearchEffect, SearchState};

impl SearchState {
    /// Cancel an in-flight first-page or load-more request. A pending
    /// load-more restores the previous page so results stay visible.
    pub(super) fn cancel_inflight(&mut self) {
        let mut cancel_generation = None;
        let mut clear_backend = false;
        if let Some(backend) = self.backend.as_mut() {
            match &mut backend.phase {
                BackendPhase::Pending => {
                    cancel_generation = Some(backend.generation);
                    clear_backend = true;
                }
                BackendPhase::LoadingMore {
                    hits,
                    next_cursor,
                    took_ms,
                } => {
                    cancel_generation = Some(backend.generation);
                    let old_hits = std::mem::take(hits);
                    let old_cursor = std::mem::take(next_cursor);
                    let old_took = *took_ms;
                    backend.phase = BackendPhase::Ready {
                        hits: old_hits,
                        next_cursor: old_cursor,
                        took_ms: old_took,
                    };
                }
                BackendPhase::Ready { .. } | BackendPhase::Failed(_) => {}
            }
        }
        if clear_backend {
            self.backend = None;
        }
        if let Some(generation) = cancel_generation {
            self.request_generation = self.request_generation.wrapping_add(1);
            self.emit(SearchEffect::Cancel { generation });
        }
    }

    pub(super) fn next_generation(&mut self) -> u64 {
        self.request_generation = self.request_generation.wrapping_add(1).max(1);
        self.request_generation
    }

    pub(super) fn apply_filter_change(&mut self) {
        self.load_more_error = None;
        self.active = 0;
        if self.query.trim().is_empty() {
            return;
        }
        self.start_search(false);
    }

    pub(super) fn ensure_filter(option: Option<String>) -> Option<String> {
        option
            .map(|value| value.trim().to_owned())
            .filter(|value| !value.is_empty())
    }

    /// Validate the current query and schedule a backend request (or clear
    /// backend state on empty/invalid input). With `append = true` keeps the
    /// visible page and requests the stored `next_cursor`.
    pub(super) fn start_search(&mut self, append: bool) {
        self.load_more_error = None;
        let trimmed = self.query.trim().to_owned();
        if trimmed.is_empty() {
            self.cancel_inflight();
            self.backend = None;
            self.validation_error = None;
            self.active = 0;
            return;
        }
        if let Err(err) = crate::query::validate_query(&trimmed) {
            self.cancel_inflight();
            self.backend = None;
            self.validation_error = Some(err);
            return;
        }
        self.validation_error = None;

        let mut cursor = String::new();
        if append {
            let Some(backend) = self.backend.as_ref() else {
                return;
            };
            if backend.query != trimmed || !matches!(backend.phase, BackendPhase::Ready { .. }) {
                return;
            }
            let BackendPhase::Ready {
                hits,
                next_cursor,
                took_ms,
            } = backend.phase.clone()
            else {
                return;
            };
            if next_cursor.is_empty() {
                return;
            }
            cursor = next_cursor.clone();
            if let Some(backend) = self.backend.as_mut() {
                backend.phase = BackendPhase::LoadingMore {
                    hits,
                    next_cursor,
                    took_ms,
                };
            }
        } else {
            self.cancel_inflight();
            self.active = 0;
            self.backend = Some(BackendState {
                query: trimmed.clone(),
                generation: 0,
                phase: BackendPhase::Pending,
            });
        }

        let generation = self.next_generation();
        if let Some(backend) = self.backend.as_mut() {
            backend.generation = generation;
        }
        let request = SearchRequest {
            query: trimmed,
            scope: GlobalSearchScope::All,
            mode: self.mode,
            filter: self.filter.clone(),
            limit: self.limit,
            cursor,
        };
        self.emit(SearchEffect::Request {
            generation,
            request,
            append,
        });
    }
}

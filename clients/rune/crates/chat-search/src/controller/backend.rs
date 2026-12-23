//! Backend result handling for first-page and load-more requests.

use crate::error::SearchError;
use crate::model::{SearchHit, SearchPage};

use super::types::{BackendPhase, SearchState};

impl SearchState {
    pub(super) fn handle_backend_result(
        &mut self,
        generation: u64,
        result: Result<SearchPage, SearchError>,
    ) {
        let current_query = self.query.trim().to_owned();
        let matches = self.backend.as_ref().is_some_and(|backend| {
            backend.generation == generation && backend.query == current_query
        });
        if !matches {
            self.stale_results_ignored += 1;
            return;
        }
        let filter = self.filter.clone();
        let was_pending = matches!(
            self.backend.as_ref().map(|b| &b.phase),
            Some(BackendPhase::Pending)
        );
        let was_loading_more = matches!(
            self.backend.as_ref().map(|b| &b.phase),
            Some(BackendPhase::LoadingMore { .. })
        );
        if !was_pending && !was_loading_more {
            return;
        }

        match result {
            Ok(page) => {
                let new_hits: Vec<SearchHit> = page
                    .hits
                    .into_iter()
                    .filter(|hit| filter.matches_message(&hit.message))
                    .collect();
                if was_pending {
                    if let Some(backend) = self.backend.as_mut() {
                        backend.phase = BackendPhase::Ready {
                            hits: new_hits,
                            next_cursor: page.next_cursor,
                            took_ms: page.took_ms,
                        };
                    }
                    self.active = 0;
                    self.load_more_error = None;
                } else {
                    let mut append_error = None;
                    if let Some(backend) = self.backend.as_mut() {
                        if let BackendPhase::LoadingMore { hits, .. } = &mut backend.phase {
                            let mut combined = std::mem::take(hits);
                            let mut seen = std::collections::HashSet::<String>::new();
                            for hit in &combined {
                                seen.insert(hit.message.id.clone());
                            }
                            for hit in new_hits {
                                if seen.insert(hit.message.id.clone()) {
                                    combined.push(hit);
                                }
                            }
                            backend.phase = BackendPhase::Ready {
                                hits: combined,
                                next_cursor: page.next_cursor,
                                took_ms: page.took_ms,
                            };
                        } else {
                            append_error = Some(SearchError::Other("lost pagination state".into()));
                        }
                    }
                    self.load_more_error = append_error;
                }
            }
            Err(err) => {
                if was_pending {
                    if let Some(backend) = self.backend.as_mut() {
                        backend.phase = BackendPhase::Failed(err);
                    }
                } else {
                    // Keep the already-loaded page and surface the failure;
                    // a later LoadMore retries with the same cursor.
                    if let Some(backend) = self.backend.as_mut() {
                        if let BackendPhase::LoadingMore {
                            hits,
                            next_cursor,
                            took_ms,
                        } = &mut backend.phase
                        {
                            let old_hits = std::mem::take(hits);
                            let old_cursor = std::mem::take(next_cursor);
                            let old_took = *took_ms;
                            backend.phase = BackendPhase::Ready {
                                hits: old_hits,
                                next_cursor: old_cursor,
                                took_ms: old_took,
                            };
                        }
                    }
                    self.load_more_error = Some(err);
                }
            }
        }
    }
}

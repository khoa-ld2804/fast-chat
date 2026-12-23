//! Transport bridge between controller effects and `chat_core::ChatRpc`.
//!
//! - [`execute_search_effect`] is the async building block for integrations
//!   already running on Tokio (it fulfils `SearchEffect::Request` with a
//!   `SearchAction::BackendResult` carrying the generation it was sent with).
//! - [`SearchWorker`] wires the same call into Rune's [`Latest`] latest-wins
//!   worker: `submit` starts the RPC off the UI thread, superseded requests
//!   drop stale answers, and `poll` (from `AppSpec::poll`) applies the answer.
//!   `ChatRpc`'s interceptor attaches the session bearer token.

use std::sync::Arc;

use rune::Latest;

use crate::controller::{SearchAction, SearchEffect, SearchState};
use crate::error::SearchError;
use crate::model::SearchPage;
use crate::query::SearchRequest;
use crate::rpc::SearchRpc;

/// Fulfil one controller effect. Returns the action to dispatch when the
/// effect was a backend request; `Cancel`/`Jump`/`Closed` return `None`.
pub async fn execute_search_effect(rpc: &SearchRpc, effect: SearchEffect) -> Option<SearchAction> {
    match effect {
        SearchEffect::Request {
            generation,
            request,
            ..
        } => {
            let result: Result<SearchPage, SearchError> = rpc.search_messages(&request).await;
            Some(SearchAction::BackendResult { generation, result })
        }
        SearchEffect::Cancel { .. } | SearchEffect::Jump(_) | SearchEffect::Closed => None,
    }
}

/// Convenience: execute a request if `effect` is a request effect. Used by
/// tests and simple executors.
pub async fn search_request(
    rpc: &SearchRpc,
    request: &SearchRequest,
) -> Result<SearchPage, SearchError> {
    rpc.search_messages(request).await
}

/// Rune `Latest`-backed executor for search requests.
///
/// Wiring in an `AppSpec`:
/// ```ignore
/// // init: state.search_worker = SearchWorker::new().ok(); (shared via Arc)
/// setup: Some(|s, waker| s.search_worker.set_waker(waker)),
/// poll: Some(|s, _cx, tx| {
///     if s.search_worker.apply_ready(&mut s.search) { tx.instant(); true } else { false }
/// }),
/// ```
/// After each `SearchState::dispatch`, pass `take_effects()` to
/// [`SearchWorker::handle_effects`] (which submits requests/cancels them and
/// returns navigation/close effects for the integration to handle).
pub struct SearchWorker {
    runtime: Arc<tokio::runtime::Runtime>,
    latest: Latest<(u64, Result<SearchPage, SearchError>)>,
}

impl SearchWorker {
    pub fn new() -> std::io::Result<Self> {
        Ok(Self {
            runtime: Arc::new(tokio::runtime::Runtime::new()?),
            latest: Latest::default(),
        })
    }

    /// Attach the Rune `Waker` from `AppSpec::setup`.
    pub fn set_waker(&self, waker: rune::Waker) {
        self.latest.set_waker(waker);
    }

    /// Submit a backend request; supersedes any previous in-flight request.
    pub fn submit(&self, rpc: &SearchRpc, generation: u64, request: SearchRequest) {
        let rpc = rpc.clone();
        let runtime = Arc::clone(&self.runtime);
        self.latest
            .request((generation, request), move |(generation, request)| {
                let result = runtime.block_on(rpc.search_messages(&request));
                (generation, result)
            });
    }

    /// Cancel an in-flight request/answer (Cancel or Close effects).
    pub fn cancel(&self) {
        self.latest.cancel();
    }

    /// Consume a cancelled/invalidated generation's answer without dispatching
    /// it stale (the generation check in `SearchState` would ignore it too).
    pub fn apply_ready(&self, state: &mut SearchState) -> bool {
        let Some((generation, result)) = self.latest.take() else {
            return false;
        };
        state.dispatch(SearchAction::BackendResult { generation, result });
        true
    }

    /// Process controller effects: submit `Request`s, cancel on `Cancel`, and
    /// return non-RPC effects (`Jump`/`Closed`) to the integration caller.
    pub fn handle_effects(
        &self,
        rpc: &SearchRpc,
        effects: impl IntoIterator<Item = SearchEffect>,
    ) -> Vec<SearchEffect> {
        let mut passthrough = Vec::new();
        for effect in effects {
            match effect {
                SearchEffect::Request {
                    generation,
                    request,
                    ..
                } => self.submit(rpc, generation, request),
                SearchEffect::Cancel { .. } => self.cancel(),
                other => passthrough.push(other),
            }
        }
        passthrough
    }

    /// True while the newest request is running or its answer awaits polling.
    pub fn is_busy(&self) -> bool {
        self.latest.is_busy()
    }
}

impl std::fmt::Debug for SearchWorker {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SearchWorker")
            .field("busy", &self.latest.is_busy())
            .finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::controller::SearchAction as Action;
    use crate::model::SearchHit;
    use chat_core::proto;
    use chat_proto::v1;

    #[tokio::test]
    async fn execute_effect_returns_generation_tagged_result() {
        let rpc = SearchRpc::new(
            chat_core::ChatRpc::connect_lazy(&chat_core::AppConfig::default()).unwrap(),
        );
        // Invalid query never reaches the network; mapping still yields a
        // BackendResult action carrying the same generation.
        let action = execute_search_effect(
            &rpc,
            SearchEffect::Request {
                generation: 9,
                request: SearchRequest {
                    query: "x".repeat(300),
                    ..SearchRequest::default()
                },
                append: false,
            },
        )
        .await;
        match action {
            Some(Action::BackendResult { generation, result }) => {
                assert_eq!(generation, 9);
                assert_eq!(result.unwrap_err(), SearchError::QueryTooLong);
            }
            other => panic!("unexpected action: {other:?}"),
        }
        assert!(
            execute_search_effect(&rpc, SearchEffect::Cancel { generation: 1 })
                .await
                .is_none()
        );
        assert!(
            execute_search_effect(&rpc, SearchEffect::Closed)
                .await
                .is_none()
        );
    }

    #[test]
    fn worker_builds_and_formats_debug() {
        let worker = SearchWorker::new().unwrap();
        assert!(!worker.is_busy());
        assert!(format!("{worker:?}").contains("SearchWorker"));
    }

    #[test]
    fn hit_construct_helpers_roundtrip() {
        let hit = SearchHit::from_proto(v1::MessageSearchHit {
            message: Some(proto::Message {
                id: "m".into(),
                ..Default::default()
            }),
            score: 1.0,
            room_name: "r".into(),
            snippet: "s".into(),
        })
        .unwrap();
        assert_eq!(hit.message.id, "m");
        assert!(SearchHit::from_proto(v1::MessageSearchHit::default()).is_none());
    }
}

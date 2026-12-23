//! RPC integration for ParadeDB/BM25 message search.
//!
//! `SearchService.SearchMessages` is the only backend search over messages
//! (`SearchTasks` is project-management task search and is intentionally not
//! used by global search). The Go core applies Lindera/IPADIC Japanese
//! tokenization and BM25 ranking; this module validates the contract request,
//! forwards it over the shared authenticated [`ChatRpc`] channel, converts
//! hits into domain models and applies the filters the proto lacks.

use std::future::Future;
use std::time::Duration;

use chat_core::{ChatRpc, CoreError, proto};
use chat_proto::v1;

use crate::error::SearchError;
use crate::model::{SearchFilter, SearchHit, SearchPage};
use crate::query::{SearchRequest, decode_cursor, encode_cursor, to_proto_request};

/// Contract request budget (`docs/10` §3.12): 5 s wall clock for one search.
pub const SEARCH_REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

/// Upper bound on backend pages scanned to satisfy client-side filters in
/// one call; remaining matches stay reachable through `next_cursor`.
pub const MAX_FILTER_SCAN_PAGES: usize = 20;

/// Thin wrapper around `ChatRpc` for the search service.
#[derive(Clone)]
pub struct SearchRpc {
    rpc: ChatRpc,
    timeout: Duration,
}

impl SearchRpc {
    pub fn new(rpc: ChatRpc) -> Self {
        let timeout = rpc.rpc_timeout().min(SEARCH_REQUEST_TIMEOUT);
        Self { rpc, timeout }
    }

    pub fn chat_rpc(&self) -> &ChatRpc {
        &self.rpc
    }

    /// Effective per-search deadline (never above the 5 s search budget).
    pub fn request_timeout(&self) -> Duration {
        self.timeout
    }

    /// Run `SearchMessages` for one validated request.
    ///
    /// `workspace_id` is forwarded in the proto; room/author/date/attachment
    /// filters are applied client-side to the returned hits. Because the
    /// proto has no fields for those filters, pages are scanned until the
    /// requested limit is filled (or rows are exhausted) so filtered-out rows
    /// do not underfill pages or silently stall `next_cursor`.
    pub async fn search_messages(
        &self,
        request: &SearchRequest,
    ) -> Result<SearchPage, SearchError> {
        let rpc = self.rpc.clone();
        let timeout = self.timeout;
        tokio::time::timeout(
            timeout,
            search_messages_with(request, move |proto_request| {
                let rpc = rpc.clone();
                async move {
                    let mut client = rpc.search();
                    client
                        .search_messages(proto_request)
                        .await
                        .map(tonic::Response::into_inner)
                        .map_err(CoreError::from_status)
                }
            }),
        )
        .await
        .map_err(|_| SearchError::Unavailable("search request timed out".into()))?
    }
}

/// Request/response mapping decoupled from tonic so it is testable without
/// a live server and reusable by alternate transports.
///
/// - validates query/limit/cursor via the proto request builder;
/// - converts `MessageSearchHit`s, dropping malformed hits and tombstones;
/// - applies the extended [`SearchFilter`] to each hit;
/// - preserves backend `next_cursor` and `took_ms`.
pub async fn search_messages_with<F, Fut>(
    request: &SearchRequest,
    mut call: F,
) -> Result<SearchPage, SearchError>
where
    F: FnMut(v1::SearchMessagesRequest) -> Fut,
    Fut: Future<Output = Result<v1::SearchMessagesResponse, CoreError>>,
{
    let base = to_proto_request(request)?;
    let limit = base.limit as usize;
    let filter = &request.filter;
    let mut cursor = base.cursor.clone();
    let mut hits = Vec::new();
    let mut took_ms = 0u32;

    for page_index in 0..MAX_FILTER_SCAN_PAGES {
        let page_offset = decode_cursor(&cursor)?;
        let mut proto_request = base.clone();
        proto_request.cursor = cursor.clone();
        let response = call(proto_request).await.map_err(SearchError::from)?;
        took_ms = took_ms.saturating_add(response.took_ms);
        let next_cursor = response.next_cursor.clone();
        let raw_len = response.hits.len();
        for (raw_index, raw_hit) in response.hits.into_iter().enumerate() {
            let Some(hit) = SearchHit::from_proto(raw_hit) else {
                continue;
            };
            if hit.message.deleted_at.is_some() || !filter.matches_message(&hit.message) {
                continue;
            }
            hits.push(hit);
            if hits.len() >= limit {
                let next_cursor = if raw_index + 1 < raw_len {
                    encode_cursor(page_offset + raw_index + 1)
                } else {
                    next_cursor
                };
                return Ok(SearchPage {
                    hits,
                    next_cursor,
                    took_ms,
                });
            }
        }
        if next_cursor.is_empty() {
            return Ok(SearchPage {
                hits,
                next_cursor: String::new(),
                took_ms,
            });
        }
        if page_index + 1 >= MAX_FILTER_SCAN_PAGES {
            return Ok(SearchPage {
                hits,
                next_cursor,
                took_ms,
            });
        }
        cursor = next_cursor;
    }
    Ok(SearchPage {
        hits,
        next_cursor: cursor,
        took_ms,
    })
}

/// Convert and filter a proto response into a page.
pub fn filter_response(filter: &SearchFilter, response: v1::SearchMessagesResponse) -> SearchPage {
    let hits = response
        .hits
        .into_iter()
        .filter_map(SearchHit::from_proto)
        .filter(|hit| hit.message.deleted_at.is_none())
        .filter(|hit| filter.matches_message(&hit.message))
        .collect();
    SearchPage {
        hits,
        next_cursor: response.next_cursor,
        took_ms: response.took_ms,
    }
}

/// Build a proto response for tests/tools from plain messages.
pub fn hit_from_message(
    message: proto::Message,
    score: f64,
    room_name: &str,
    snippet: &str,
) -> v1::MessageSearchHit {
    v1::MessageSearchHit {
        message: Some(message),
        score,
        room_name: room_name.to_owned(),
        snippet: snippet.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::SearchFilter;

    fn message(id: &str, room_id: &str, sender: &str, text: &str, ts_ms: i64) -> proto::Message {
        proto::Message {
            id: id.into(),
            room_id: room_id.into(),
            sender_id: sender.into(),
            text: text.into(),
            created_at: Some(prost_types::Timestamp {
                seconds: ts_ms / 1000,
                nanos: ((ts_ms % 1000) * 1_000_000) as i32,
            }),
            ..proto::Message::default()
        }
    }

    #[tokio::test]
    async fn maps_request_and_filters_extended_fields() {
        let request = SearchRequest {
            query: "  design  ".into(),
            limit: 0,
            cursor: crate::query::encode_cursor(25),
            filter: SearchFilter {
                workspace_id: Some("ws1".into()),
                room_id: Some("r1".into()),
                author_id: Some("u1".into()),
                after_ms: Some(1_000),
                before_ms: Some(5_000),
                has_attachment: true,
            },
            ..SearchRequest::default()
        };
        let page = search_messages_with(&request, |proto_req| async move {
            assert_eq!(proto_req.query, "design");
            assert_eq!(proto_req.workspace_id, "ws1");
            assert_eq!(proto_req.limit, 25);
            assert_eq!(proto_req.cursor, crate::query::encode_cursor(25));
            let mut good = message("m1", "r1", "u1", "design tokens", 2_000);
            good.attachments.push(proto::Attachment {
                id: "a1".into(),
                ..proto::Attachment::default()
            });
            Ok(v1::SearchMessagesResponse {
                hits: vec![
                    hit_from_message(good, 7.5, "general", "design tokens"),
                    // Filtered: wrong room.
                    hit_from_message(
                        message("m2", "r2", "u1", "design", 2_000),
                        9.0,
                        "other",
                        "design",
                    ),
                    // Filtered: no attachment.
                    hit_from_message(
                        message("m3", "r1", "u1", "design", 2_000),
                        9.0,
                        "general",
                        "design",
                    ),
                    // Filtered: deleted tombstone.
                    {
                        let mut m = message("m4", "r1", "u1", "design", 2_000);
                        m.attachments.push(proto::Attachment {
                            id: "a2".into(),
                            ..Default::default()
                        });
                        m.deleted_at = Some(prost_types::Timestamp {
                            seconds: 3,
                            nanos: 0,
                        });
                        hit_from_message(m, 100.0, "general", "design")
                    },
                    // Dropped: missing message body.
                    v1::MessageSearchHit {
                        message: None,
                        score: 1.0,
                        room_name: "general".into(),
                        snippet: "x".into(),
                    },
                ],
                next_cursor: String::new(),
                took_ms: 12,
            })
        })
        .await
        .unwrap();
        assert_eq!(page.hits.len(), 1);
        assert_eq!(page.hits[0].message.id, "m1");
        assert_eq!(page.hits[0].score, 7.5);
        assert_eq!(page.hits[0].room_name, "general");
        assert_eq!(page.hits[0].snippet, "design tokens");
        assert!(page.next_cursor.is_empty());
        assert_eq!(page.took_ms, 12);
    }

    #[tokio::test]
    async fn maps_core_errors_to_search_errors() {
        let request = SearchRequest {
            query: "hello".into(),
            ..SearchRequest::default()
        };
        let err = search_messages_with(&request, |_| async {
            Err(CoreError::Rpc {
                code: tonic::Code::InvalidArgument,
                message: "syntax error".into(),
                detail: Some(chat_core::ErrorInfo {
                    reason: "invalid_query".into(),
                    ..Default::default()
                }),
            })
        })
        .await
        .unwrap_err();
        assert_eq!(err.reason(), "invalid_query");
        assert!(matches!(err, SearchError::InvalidQuery(_)));

        let unauth = search_messages_with(&request, |_| async {
            Err(CoreError::Rpc {
                code: tonic::Code::Unauthenticated,
                message: "unauthenticated".into(),
                detail: None,
            })
        })
        .await
        .unwrap_err();
        assert_eq!(unauth, SearchError::Unauthenticated);

        let unavailable = search_messages_with(&request, |_| async {
            Err(CoreError::Rpc {
                code: tonic::Code::Unavailable,
                message: "storage unavailable".into(),
                detail: None,
            })
        })
        .await
        .unwrap_err();
        assert!(unavailable.is_unavailable());
        assert_eq!(unavailable.reason(), "storage_unavailable");
    }

    #[tokio::test]
    async fn filters_scan_multiple_backend_pages_until_limit_filled() {
        let request = SearchRequest {
            query: "design".into(),
            limit: 2,
            filter: SearchFilter {
                room_id: Some("r1".into()),
                ..SearchFilter::default()
            },
            ..SearchRequest::default()
        };
        let mut calls = 0u32;
        let page = search_messages_with(&request, |proto_req| {
            calls += 1;
            async move {
                if calls == 1 {
                    assert!(proto_req.cursor.is_empty());
                    // Page 1 has one matching row and one filtered-out row.
                    Ok(v1::SearchMessagesResponse {
                        hits: vec![
                            hit_from_message(
                                message("m1", "r1", "u1", "design", 2_000),
                                9.0,
                                "general",
                                "design",
                            ),
                            hit_from_message(
                                message("m2", "r2", "u1", "design", 2_000),
                                8.0,
                                "other",
                                "design",
                            ),
                        ],
                        next_cursor: encode_cursor(2),
                        took_ms: 5,
                    })
                } else {
                    assert_eq!(proto_req.cursor, encode_cursor(2));
                    Ok(v1::SearchMessagesResponse {
                        hits: vec![hit_from_message(
                            message("m3", "r1", "u1", "design", 2_000),
                            7.0,
                            "general",
                            "design",
                        )],
                        next_cursor: String::new(),
                        took_ms: 4,
                    })
                }
            }
        })
        .await
        .unwrap();
        assert_eq!(calls, 2);
        assert_eq!(page.hits.len(), 2);
        assert_eq!(page.hits[0].message.id, "m1");
        assert_eq!(page.hits[1].message.id, "m3");
        assert!(page.next_cursor.is_empty());
        assert_eq!(page.took_ms, 9);
    }

    #[tokio::test]
    async fn partial_filtered_page_rewinds_cursor_to_last_included_hit() {
        let request = SearchRequest {
            query: "design".into(),
            limit: 1,
            filter: SearchFilter {
                room_id: Some("r1".into()),
                ..SearchFilter::default()
            },
            ..SearchRequest::default()
        };
        let page = search_messages_with(&request, |proto_req| async move {
            assert!(proto_req.cursor.is_empty());
            Ok(v1::SearchMessagesResponse {
                hits: vec![
                    hit_from_message(
                        message("m1", "r1", "u1", "design", 2_000),
                        9.0,
                        "general",
                        "design",
                    ),
                    hit_from_message(
                        message("m2", "r2", "u1", "design", 2_000),
                        8.0,
                        "other",
                        "design",
                    ),
                ],
                next_cursor: encode_cursor(2),
                took_ms: 3,
            })
        })
        .await
        .unwrap();
        assert_eq!(page.hits.len(), 1);
        // The unconsumed tail of the scanned server page remains reachable.
        assert_eq!(page.next_cursor, encode_cursor(1));
    }

    #[tokio::test]
    async fn search_timeout_is_capped_at_contract_budget() {
        let mut config = chat_core::AppConfig::default();
        config.rpc_timeout = Duration::from_secs(20);
        let rpc = ChatRpc::connect_lazy(&config).unwrap();
        let search = SearchRpc::new(rpc);
        assert_eq!(search.request_timeout(), Duration::from_secs(5));
    }

    #[tokio::test]
    async fn rejects_invalid_requests_before_calling_transport() {
        let called = std::sync::atomic::AtomicBool::new(false);
        let request = SearchRequest {
            query: "x".repeat(257),
            ..SearchRequest::default()
        };
        let err = search_messages_with(&request, |_| {
            called.store(true, std::sync::atomic::Ordering::SeqCst);
            async { unreachable!() }
        })
        .await
        .unwrap_err();
        assert_eq!(err, SearchError::QueryTooLong);
        assert!(!called.load(std::sync::atomic::Ordering::SeqCst));
    }
}

//! Fast Chat native search domain (Rune desktop + mobile).
//!
//! Layers:
//! - [`model`] — scopes, filters, hits/results and jump targets.
//! - [`query`] — contract validation, base64url cursors, phrase/keyword query
//!   parsing and `SearchMessagesRequest` mapping (docs/10 §3.12).
//! - [`rpc`] — `chat_core::ChatRpc` ParadeDB/BM25 `SearchService.SearchMessages`
//!   integration with client-side room/author/date/attachment filtering.
//! - [`text`] — Unicode-safe folding, CJK/Japanese tokens, snippets and
//!   highlight byte ranges.
//! - [`local`] — local corpus from loaded rooms/messages/attachments/users,
//!   web-parity ranking, scope counts and filtering.
//! - [`merge`] — backend hit → result conversion and server/local merge rules.
//! - [`controller`] — `SearchState` / `SearchAction` / `SearchEffect` state
//!   machine with latest-wins cancellation, pagination and fallback.
//! - [`runtime`] — async effect execution and Rune `Latest` worker bridging
//!   controller requests to `ChatRpc` off the UI thread.
//! - [`recent`] — recent-search normalization and JSON envelope helpers.
//! - [`view`] — responsive Rune palette/overlay view using `chat_ui` tokens.
//!
//! Typical integration:
//! 1. Build a `SearchState` from `documents_from_store(&store, &users)`.
//! 2. Implement [`view::SearchHost`] on the app state and mount
//!    `view::<AppState>(&state, cx)` while `state.search().is_open()`.
//! 3. After dispatch, drain `take_effects()`: execute `Request` effects with
//!    [`runtime::execute_search_effect`] (or [`runtime::SearchWorker`] +
//!    `Latest`), dispatch the returned `BackendResult`, handle `Jump` by
//!    opening the room and scrolling to the message, and `Closed`/`Jump` by
//!    unmounting the overlay.

pub mod controller;
pub mod error;
pub mod local;
pub mod merge;
pub mod model;
pub mod query;
pub mod recent;
pub mod rpc;
pub mod runtime;
pub mod text;
pub mod view;

pub use controller::{SearchAction, SearchEffect, SearchState};
pub use error::SearchError;
pub use local::{
    LocalSearchOptions, SearchIndex, build_search_index, documents_from_store, filter_by_scope,
    scope_counts, search_index, search_index_with_fallback, search_store,
};
pub use merge::{merge_results, room_label_for_hit, search_result_from_hit};
pub use model::{
    DEFAULT_LIMIT, GlobalSearchScope, JumpTarget, MAX_LIMIT, MAX_QUERY_RUNES, SNIPPET_RUNES,
    ScopeCounts, SearchDocument, SearchFilter, SearchHit, SearchKind, SearchMode, SearchPage,
    SearchResult, author_name_map, find_loaded_message, find_local_message, timestamp_ms,
};
pub use query::{
    ParsedQuery, QueryClause, SearchRequest, decode_cursor, encode_cursor, parse_query,
    to_proto_request, validate_limit, validate_query, validate_request,
};
pub use recent::{
    RECENT_QUERY_MAX_CHARS, RECENT_SEARCHES_KEY, RECENT_SEARCHES_LIMIT, RECENT_SEARCHES_VERSION,
    add_recent_search, normalize_recent_list, normalize_recent_query, recent_searches_json,
    remove_recent_search, restore_recent_searches,
};
pub use rpc::{SearchRpc, hit_from_message, search_messages_with};
pub use runtime::{SearchWorker, execute_search_effect};
pub use text::{
    HighlightPart, fold_text, highlight_parts, highlight_ranges, make_local_snippet, make_snippet,
    plain_text_from_markdown, relative_time_label, term_variants, tokenize_query,
};
pub use view::{SearchHost, handle_key_event, view};

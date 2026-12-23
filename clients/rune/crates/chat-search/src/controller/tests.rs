//! Controller core tests: helpers and request/response lifecycle.

use chat_core::proto;

use crate::error::SearchError;
use crate::model::{
    GlobalSearchScope, JumpTarget, SearchDocument, SearchFilter, SearchHit, SearchKind, SearchPage,
    timestamp_ms,
};
use crate::query::encode_cursor;

use super::*;

mod flows;

fn msg(id: &str, room: &str, sender: &str, text: &str, ts_ms: i64) -> proto::Message {
    proto::Message {
        id: id.into(),
        room_id: room.into(),
        sender_id: sender.into(),
        text: text.into(),
        created_at: Some(prost_types::Timestamp {
            seconds: ts_ms / 1000,
            nanos: ((ts_ms % 1000) * 1_000_000) as i32,
        }),
        ..proto::Message::default()
    }
}

fn hit(message: proto::Message, score: f64, room_name: &str) -> SearchHit {
    SearchHit {
        message,
        score,
        room_name: room_name.into(),
        snippet: String::new(),
    }
}

fn state() -> SearchState {
    let docs = vec![
        SearchDocument::message(
            "message:local1",
            "r1",
            "#general",
            "maya",
            "Maya Chen",
            "local design tokens note",
            10_000,
            false,
        ),
        crate::model::SearchDocument {
            id: "file:a1".into(),
            kind: SearchKind::File,
            title: "design-tokens.pdf".into(),
            body: "Shared in #general by Maya Chen".into(),
            meta: Some("#general · File".into()),
            room_id: Some("r1".into()),
            room_label: Some("#general".into()),
            author_id: Some("maya".into()),
            author_name: Some("Maya Chen".into()),
            has_attachment: true,
            file_kind: Some("file".into()),
            ..SearchDocument::default()
        },
    ];
    let users = vec![
        proto::User {
            id: "maya".into(),
            display_name: "Maya Chen".into(),
            ..Default::default()
        },
        proto::User {
            id: "theo".into(),
            display_name: "Theo".into(),
            ..Default::default()
        },
    ];
    SearchState::new(docs, users)
        .with_now_ms(100_000)
        .with_open(true)
}

#[test]
fn query_emits_request_validates_and_races_by_generation() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("  design  ".into()));
    let effects = s.take_effects();
    assert_eq!(effects.len(), 1);
    let SearchEffect::Request {
        generation: gen1,
        request,
        append,
    } = &effects[0]
    else {
        panic!("expected request");
    };
    assert_eq!(request.query, "design");
    assert_eq!(request.limit, 25);
    assert!(!append);
    assert!(s.is_loading());
    // While pending, local corpus is visible (including local messages).
    assert!(s.results().iter().any(|r| r.id == "message:local1"));

    // New query supersedes the first request.
    s.dispatch(SearchAction::SetQuery("design tokens".into()));
    let effects = s.take_effects();
    assert!(matches!(effects[0], SearchEffect::Cancel { generation } if generation == *gen1));
    let SearchEffect::Request {
        generation: gen2, ..
    } = &effects[1]
    else {
        panic!()
    };

    // Stale result for gen1 is ignored.
    s.dispatch(SearchAction::BackendResult {
        generation: *gen1,
        result: Ok(SearchPage {
            hits: vec![hit(msg("stale", "r1", "maya", "stale", 1), 1.0, "general")],
            next_cursor: String::new(),
            took_ms: 1,
        }),
    });
    assert_eq!(s.stale_results_ignored(), 1);
    assert!(s.results().iter().all(|r| r.id != "message:stale"));

    // Current result lands: server hits lead, local file appended, local messages hidden.
    s.dispatch(SearchAction::BackendResult {
        generation: *gen2,
        result: Ok(SearchPage {
            hits: vec![hit(
                msg("m1", "r1", "maya", "design tokens from server", 50_000),
                4.2,
                "general",
            )],
            next_cursor: encode_cursor(25),
            took_ms: 7,
        }),
    });
    assert!(!s.is_loading());
    let results = s.results();
    assert_eq!(results.len(), 2);
    assert_eq!(results[0].id, "message:m1");
    assert_eq!(results[0].title, "Maya Chen");
    assert_eq!(results[0].meta, "#general");
    assert_eq!(results[0].snippet, "design tokens from server");
    assert_eq!(results[1].id, "file:a1");
    assert!(results.iter().all(|r| r.id != "message:local1"));
    assert!(s.has_more());
    assert_eq!(s.took_ms(), Some(7));
    assert!(s.recent_searches().is_empty());
}

#[test]
fn local_fallback_uses_strict_to_any_fallback_and_respects_limit() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("design keyboard".into()));
    // Backend pending: strict all-token match is empty, but the local
    // corpus still exposes any-token matches instead of an empty screen.
    let pending = s.results();
    assert!(
        pending.iter().any(|r| r.id == "message:local1"),
        "multi-word local fallback must surface partial matches: {pending:?}"
    );
    let _ = s.take_effects();

    // Limit caps local rows (default local_results used to return all).
    s.dispatch(SearchAction::SetQuery("design".into()));
    let _ = s.take_effects();
    s.dispatch(SearchAction::SetLimit(1));
    let limited = s.results();
    assert_eq!(limited.len(), 1);
    let counts = s.scope_counts();
    assert!(counts.all <= 1);
}

#[test]
fn backend_failure_falls_back_to_local_and_refresh_recovers() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("design".into()));
    let request_gen = match &s.take_effects()[0] {
        SearchEffect::Request { generation, .. } => *generation,
        _ => panic!(),
    };
    s.dispatch(SearchAction::BackendResult {
        generation: request_gen,
        result: Err(SearchError::Unavailable("storage unavailable".into())),
    });
    assert!(s.is_fallback());
    assert_eq!(
        s.backend_error().map(SearchError::reason),
        Some("storage_unavailable")
    );
    let local = s.results();
    assert!(local.iter().any(|r| r.id == "message:local1"));
    assert!(local.iter().any(|r| r.id == "file:a1"));

    s.dispatch(SearchAction::Refresh);
    let effects = s.take_effects();
    let SearchEffect::Request { generation, .. } = &effects[0] else {
        panic!()
    };
    assert_ne!(*generation, request_gen);
    assert!(!s.is_fallback());
    s.dispatch(SearchAction::BackendResult {
        generation: *generation,
        result: Ok(SearchPage {
            hits: vec![],
            next_cursor: String::new(),
            took_ms: 2,
        }),
    });
    assert!(!s.is_fallback());
    // Server page is current with zero hits -> only non-message local rows.
    assert!(s.results().iter().all(|r| r.kind != SearchKind::Message));
    assert!(s.results().iter().any(|r| r.id == "file:a1"));
}

#[test]
fn pagination_loads_more_dedupes_and_keeps_page_on_error() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("design".into()));
    let gen1 = match &s.take_effects()[0] {
        SearchEffect::Request { generation, .. } => *generation,
        _ => panic!(),
    };
    s.dispatch(SearchAction::BackendResult {
        generation: gen1,
        result: Ok(SearchPage {
            hits: vec![hit(
                msg("m1", "r1", "maya", "design one", 1),
                5.0,
                "general",
            )],
            next_cursor: encode_cursor(25),
            took_ms: 3,
        }),
    });
    s.dispatch(SearchAction::LoadMore);
    let effects = s.take_effects();
    let SearchEffect::Request {
        generation: gen2,
        request,
        append,
    } = &effects[0]
    else {
        panic!()
    };
    assert!(append);
    assert_eq!(request.cursor, encode_cursor(25));
    assert!(s.is_loading());
    assert!(
        s.results().iter().any(|r| r.id == "message:m1"),
        "current page stays visible"
    );
    // Duplicate m1 + new m2.
    s.dispatch(SearchAction::BackendResult {
        generation: *gen2,
        result: Ok(SearchPage {
            hits: vec![
                hit(msg("m1", "r1", "maya", "design one", 1), 5.0, "general"),
                hit(msg("m2", "r1", "theo", "design two", 2), 3.0, "general"),
            ],
            next_cursor: String::new(),
            took_ms: 4,
        }),
    });
    let ids: Vec<String> = s.results().into_iter().map(|r| r.id).collect();
    assert_eq!(ids, vec!["message:m1", "message:m2", "file:a1"]);
    assert!(!s.has_more());

    // Load more error restores page and records error.
    s.dispatch(SearchAction::SetQuery("design two".into()));
    let gen3 = match &s.take_effects()[0] {
        SearchEffect::Request { generation, .. } => *generation,
        _ => panic!(),
    };
    s.dispatch(SearchAction::BackendResult {
        generation: gen3,
        result: Ok(SearchPage {
            hits: vec![hit(
                msg("m2", "r1", "theo", "design two", 2),
                3.0,
                "general",
            )],
            next_cursor: encode_cursor(25),
            took_ms: 3,
        }),
    });
    s.dispatch(SearchAction::LoadMore);
    let gen4 = match &s.take_effects()[0] {
        SearchEffect::Request { generation, .. } => *generation,
        _ => panic!(),
    };
    s.dispatch(SearchAction::BackendResult {
        generation: gen4,
        result: Err(SearchError::Unavailable("down".into())),
    });
    assert!(s.load_more_error().is_some());
    assert!(!s.is_fallback());
    assert!(s.results().iter().any(|r| r.id == "message:m2"));
    assert!(s.has_more());
}

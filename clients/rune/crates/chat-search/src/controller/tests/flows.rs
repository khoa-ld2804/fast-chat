//! Controller flow tests: filters, scope, validation, keyboard and recents.

use super::*;

#[test]
fn filters_and_scope_behavior() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("design".into()));
    let gen1 = match &s.take_effects()[0] {
        SearchEffect::Request {
            generation,
            request,
            ..
        } => {
            assert!(request.filter.room_id.is_none());
            *generation
        }
        _ => panic!(),
    };
    s.dispatch(SearchAction::BackendResult {
        generation: gen1,
        result: Ok(SearchPage {
            hits: vec![
                hit(
                    msg("m1", "r1", "maya", "design one", 10_000),
                    5.0,
                    "general",
                ),
                hit(msg("m2", "r2", "theo", "design two", 20_000), 4.0, "other"),
            ],
            next_cursor: String::new(),
            took_ms: 1,
        }),
    });
    assert_eq!(s.results().len(), 3); // 2 server hits + local file (local messages hidden)

    // Room filter re-requests and filters hits client-side.
    s.dispatch(SearchAction::SetRoomFilter(Some(" r2 ".into())));
    let effects = s.take_effects();
    let SearchEffect::Request {
        generation,
        request,
        append,
    } = &effects[0]
    else {
        panic!()
    };
    assert!(!append);
    assert_eq!(request.filter.room_id.as_deref(), Some("r2"));
    s.dispatch(SearchAction::BackendResult {
        generation: *generation,
        result: Ok(SearchPage {
            hits: vec![
                hit(
                    msg("m1", "r1", "maya", "design one", 10_000),
                    5.0,
                    "general",
                ),
                hit(msg("m2", "r2", "theo", "design two", 20_000), 4.0, "other"),
            ],
            next_cursor: String::new(),
            took_ms: 1,
        }),
    });
    assert!(
        s.results()
            .iter()
            .all(|r| r.room_id == "r2" || r.room_id.is_empty())
    );
    assert!(s.results().iter().any(|r| r.id == "message:m2"));
    assert!(!s.results().iter().any(|r| r.id == "message:m1"));

    s.dispatch(SearchAction::SetAuthorFilter(Some("theo".into())));
    assert_eq!(s.active_filter_count(), 2);
    s.dispatch(SearchAction::SetHasAttachment(true));
    s.dispatch(SearchAction::SetDateRange {
        after_ms: Some(15_000),
        before_ms: Some(30_000),
    });
    s.dispatch(SearchAction::SetWorkspace(Some("ws1".into())));
    let last = s.take_effects();
    let SearchEffect::Request { request, .. } = last.last().unwrap() else {
        panic!()
    };
    assert_eq!(request.filter.author_id.as_deref(), Some("theo"));
    assert!(request.filter.has_attachment);
    assert_eq!(request.filter.after_ms, Some(15_000));
    assert_eq!(request.filter.workspace_id.as_deref(), Some("ws1"));
    assert_eq!(s.active_filter_count(), 5);

    // Clear filters re-requests with default filter.
    s.dispatch(SearchAction::ClearFilters);
    let effects = s.take_effects();
    let request = effects
        .iter()
        .find_map(|effect| match effect {
            SearchEffect::Request { request, .. } => Some(request),
            _ => None,
        })
        .expect("clear filters re-requests backend");
    assert_eq!(request.filter, SearchFilter::default());
    assert!(
        effects
            .iter()
            .any(|effect| matches!(effect, SearchEffect::Cancel { .. }))
    );
    assert_eq!(s.active_filter_count(), 0);

    // Scope is local only (no request) and resets selection.
    s.dispatch(SearchAction::SetActive(Some(1)));
    s.dispatch(SearchAction::SetScope(GlobalSearchScope::Files));
    assert!(s.take_effects().is_empty());
    assert!(s.results().iter().all(|r| r.kind == SearchKind::File));
    assert_eq!(s.active_index(), 0);
    let counts = s.scope_counts();
    assert_eq!(counts.all, s.all_results().len());
    assert!(counts.files >= 1);
    assert_eq!(
        counts.messages, 1,
        "re-request is pending so local corpus shows"
    );
}

#[test]
fn validation_and_limit_errors() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("   ".into()));
    assert!(s.take_effects().is_empty());
    assert!(s.validation_error().is_none());
    assert!(s.results().is_empty());

    s.dispatch(SearchAction::SetQuery("x".repeat(257)));
    assert_eq!(
        s.validation_error().map(SearchError::reason),
        Some("query_too_long")
    );
    assert!(s.take_effects().is_empty());

    s.dispatch(SearchAction::SetQuery("design".into()));
    let _ = s.take_effects();
    s.dispatch(SearchAction::SetLimit(51));
    assert_eq!(
        s.validation_error().map(SearchError::reason),
        Some("invalid_limit")
    );
    assert!(s.take_effects().is_empty());
    assert_eq!(s.limit(), 25);
    s.dispatch(SearchAction::SetLimit(50));
    assert_eq!(s.limit(), 50);
    let effects = s.take_effects();
    let request = effects.iter().find_map(|effect| match effect {
        SearchEffect::Request { request, .. } => Some(request),
        _ => None,
    });
    assert_eq!(request.map(|r| r.limit), Some(50));
}

#[test]
fn keyboard_navigation_and_jump_targets() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("design".into()));
    let request_gen = match &s.take_effects()[0] {
        SearchEffect::Request { generation, .. } => *generation,
        _ => panic!(),
    };
    s.dispatch(SearchAction::BackendResult {
        generation: request_gen,
        result: Ok(SearchPage {
            hits: vec![hit(
                msg("m1", "r1", "maya", "design", 10_000),
                5.0,
                "general",
            )],
            next_cursor: String::new(),
            took_ms: 1,
        }),
    });
    // results: message:m1, file:a1
    assert_eq!(s.results().len(), 2);
    assert_eq!(s.active_index(), 0);
    s.dispatch(SearchAction::MoveActive(1));
    assert_eq!(s.active_index(), 1);
    s.dispatch(SearchAction::MoveActive(1));
    assert_eq!(s.active_index(), 0, "wraps around");
    s.dispatch(SearchAction::MoveActive(-1));
    assert_eq!(s.active_index(), 1, "wraps backwards");
    s.dispatch(SearchAction::SetActive(Some(99)));
    assert_eq!(s.active_index(), 1);

    s.dispatch(SearchAction::SetActive(Some(0)));
    s.dispatch(SearchAction::Activate);
    let effects = s.take_effects();
    assert_eq!(
        effects,
        vec![SearchEffect::Jump(JumpTarget {
            room_id: "r1".into(),
            message_id: Some("m1".into()),
            result_id: "message:m1".into(),
        })]
    );
    assert!(!s.is_open());
    assert_eq!(s.recent_searches(), &["design".to_owned()]);

    // Reopen; activate file result.
    s.dispatch(SearchAction::Open);
    assert!(s.is_open());
    s.dispatch(SearchAction::ActivateResult(1));
    let effects = s.take_effects();
    assert_eq!(
        effects,
        vec![SearchEffect::Jump(JumpTarget {
            room_id: "r1".into(),
            message_id: None,
            result_id: "file:a1".into(),
        })]
    );
}

#[test]
fn close_cancels_inflight_and_ignores_late_result() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("design".into()));
    let request_gen = match &s.take_effects()[0] {
        SearchEffect::Request { generation, .. } => *generation,
        _ => panic!(),
    };
    s.dispatch(SearchAction::Close);
    let effects = s.take_effects();
    assert!(matches!(effects[0], SearchEffect::Cancel { generation } if generation == request_gen));
    assert_eq!(effects[1], SearchEffect::Closed);
    assert!(!s.is_open());
    s.dispatch(SearchAction::BackendResult {
        generation: request_gen,
        result: Ok(SearchPage {
            hits: vec![hit(msg("late", "r1", "maya", "design", 1), 1.0, "general")],
            next_cursor: String::new(),
            took_ms: 1,
        }),
    });
    assert_eq!(s.stale_results_ignored(), 1);
    assert!(!s.is_loading());
}

#[test]
fn recent_actions_hydrate_pick_and_clear() {
    let mut s = state();
    s.dispatch(SearchAction::SetRecent(vec![
        "  design   tokens ".into(),
        "DESIGN TOKENS".into(),
        "東京".into(),
    ]));
    assert_eq!(
        s.recent_searches(),
        &["design tokens".to_owned(), "東京".to_owned()]
    );
    s.dispatch(SearchAction::PickRecent("design tokens".into()));
    assert_eq!(s.query(), "design tokens");
    assert_eq!(s.query_edit().text, "design tokens");
    assert_eq!(s.recent_searches()[0], "design tokens");
    assert!(matches!(s.take_effects()[0], SearchEffect::Request { .. }));
    s.dispatch(SearchAction::RemoveRecent("design tokens".into()));
    assert_eq!(s.recent_searches(), &["東京".to_owned()]);
    s.dispatch(SearchAction::RecordRecent);
    assert_eq!(s.recent_searches()[0], "design tokens");
    s.dispatch(SearchAction::ClearRecent);
    assert!(s.recent_searches().is_empty());
}

#[test]
fn corpus_update_recomputes_local_results_and_backend_page_survives() {
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("zebra".into()));
    let request_gen = match &s.take_effects()[0] {
        SearchEffect::Request { generation, .. } => *generation,
        _ => panic!(),
    };
    assert!(s.results().is_empty());
    s.dispatch(SearchAction::BackendResult {
        generation: request_gen,
        result: Err(SearchError::Unavailable("offline".into())),
    });
    let mut docs = vec![SearchDocument::message(
        "message:z1",
        "r1",
        "#general",
        "maya",
        "Maya Chen",
        "zebra crossing",
        10_000,
        false,
    )];
    s.dispatch(SearchAction::SetCorpus {
        documents: docs.clone(),
        users: vec![],
    });
    assert_eq!(s.results()[0].id, "message:z1");
    assert_eq!(s.results()[0].time, "2m ago");
    // Relative time respects SetNowMs.
    s.dispatch(SearchAction::SetNowMs(10_000 + 3 * 3_600_000));
    docs.push(SearchDocument::message(
        "message:z2",
        "r1",
        "#general",
        "maya",
        "Maya Chen",
        "zebra two",
        10_000,
        false,
    ));
    s.dispatch(SearchAction::SetCorpus {
        documents: docs,
        users: vec![],
    });
    assert_eq!(s.results()[0].time, "3h ago");
}

#[test]
fn timestamp_conversion_and_open_retries() {
    let ts = proto::Message {
        created_at: Some(prost_types::Timestamp {
            seconds: 12,
            nanos: 345_000_000,
        }),
        ..Default::default()
    };
    assert_eq!(timestamp_ms(ts.created_at.as_ref()), Some(12_345));
    let mut s = state();
    s.dispatch(SearchAction::SetQuery("design".into()));
    let _ = s.take_effects();
    s.dispatch(SearchAction::Close);
    let _ = s.take_effects();
    // Reopening keeps the query; Close cleared the cancelled request so
    // Open schedules a fresh search for it.
    s.dispatch(SearchAction::Open);
    assert!(s.is_open());
    let effects = s.take_effects();
    assert!(matches!(effects.as_slice(), [SearchEffect::Request { .. }]));
}

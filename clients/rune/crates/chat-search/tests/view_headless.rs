//! Headless Rune render/interaction tests for the search palette/mobile view.

use chat_core::proto;
use chat_search::{
    GlobalSearchScope, SearchDocument, SearchFilter, SearchHit, SearchKind, SearchPage,
    SearchState, encode_cursor, view::view,
};
use rune::{Cx, El, Env, Key, KeyEvent, Mods, Runtime};

fn app_view(state: &SearchState, cx: &mut Cx<SearchState>) -> El {
    view(state, cx)
}

fn message(id: &str, room_id: &str, sender: &str, text: &str, ts_ms: i64) -> proto::Message {
    proto::Message {
        id: id.into(),
        room_id: room_id.into(),
        sender_id: sender.into(),
        text: text.into(),
        created_at: Some(prost_types::Timestamp {
            seconds: ts_ms / 1000,
            nanos: 0,
        }),
        ..proto::Message::default()
    }
}

fn sample_state() -> SearchState {
    let docs = vec![
        SearchDocument::message(
            "message:local1",
            "r1",
            "#general",
            "maya",
            "Maya Chen",
            "local design tokens note",
            90_000,
            false,
        ),
        SearchDocument {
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
    let users = vec![proto::User {
        id: "maya".into(),
        display_name: "Maya Chen".into(),
        ..proto::User::default()
    }];
    let mut state = SearchState::new(docs, users)
        .with_now_ms(100_000)
        .with_open(true);
    state.dispatch(chat_search::SearchAction::SetQuery("design".into()));
    let generation = match state.take_effects().as_slice() {
        [chat_search::SearchEffect::Request { generation, .. }] => *generation,
        other => panic!("expected request, got {other:?}"),
    };
    state.dispatch(chat_search::SearchAction::BackendResult {
        generation,
        result: Ok(SearchPage {
            hits: vec![SearchHit {
                message: message("m1", "r1", "maya", "design tokens from server", 50_000),
                score: 4.2,
                room_name: "general".into(),
                snippet: "design tokens from server".into(),
            }],
            next_cursor: encode_cursor(25),
            took_ms: 7,
        }),
    });
    assert!(state.take_effects().is_empty());
    state
}

#[test]
fn desktop_palette_renders_within_viewport_and_activates_result() {
    let state = sample_state();
    assert_eq!(state.results()[0].id, "message:m1");
    let mut rt = Runtime::new(state, app_view, (1280.0, 800.0), Env::new(true, 2.0));
    rt.frame(0.0);
    for key in [
        "search-root",
        "search-palette",
        "search-header",
        "search-input",
        "search-field",
        "search-close",
        "search-filters",
        "search-scope-all",
        "search-scope-messages",
        "search-scope-files",
        "search-scope-people",
        "search-scope-rooms",
        "search-mode",
        "search-filter-attachment",
        "search-date-24h",
        "search-results",
        "search-result-0",
        "search-result-1",
        "search-footer",
        "search-load-more",
        "search-hints",
    ] {
        let (rect, _) = rt.presented(key).unwrap_or_else(|| panic!("missing {key}"));
        assert!(
            rect[0] >= 0.0
                && rect[1] >= 0.0
                && rect[0] + rect[2] <= 1280.5
                && rect[1] + rect[3] <= 800.5,
            "{key} overflows desktop viewport: {rect:?}"
        );
    }
    assert_eq!(rt.state.results().len(), 2);

    // Clicking the first result queues a jump to the matched message and closes.
    let (x, y) = rt.find("search-result-0").unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    let effects = rt.state.take_effects();
    assert!(
        effects.iter().any(|effect| matches!(
            effect,
            chat_search::SearchEffect::Jump(target)
                if target.room_id == "r1" && target.message_id.as_deref() == Some("m1")
        )),
        "expected Jump, got {effects:?}"
    );
    assert!(!rt.state.is_open());
}

#[test]
fn mobile_screen_renders_within_viewport_and_handles_scopes_and_escape() {
    let state = sample_state();
    let mut rt = Runtime::new(state, app_view, (390.0, 844.0), Env::new(true, 2.0));
    rt.frame(0.0);
    assert!(rt.find("search-root").is_some());
    for key in [
        "search-root",
        "search-header",
        "search-input",
        "search-field",
        "search-close",
        "search-filters",
        "search-scope-all",
        "search-scope-files",
        "search-result-0",
        "search-result-1",
        "search-footer",
        "search-load-more",
    ] {
        let (rect, _) = rt.presented(key).unwrap_or_else(|| panic!("missing {key}"));
        assert!(
            rect[0] >= -0.5
                && rect[1] >= -0.5
                && rect[0] + rect[2] <= 390.5
                && rect[1] + rect[3] <= 844.5,
            "{key} overflows mobile viewport: {rect:?}"
        );
    }

    // Scope chip filters locally without a backend request.
    let (x, y) = rt.find("search-scope-files").unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.scope(), GlobalSearchScope::Files);
    assert!(
        rt.state
            .results()
            .iter()
            .all(|r| r.kind == SearchKind::File)
    );
    assert!(rt.state.take_effects().is_empty());

    // Escape captured by the overlay closes it before any host handler.
    rt.key(KeyEvent {
        key: Key::Escape,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert!(!rt.state.is_open());
    assert!(
        rt.state
            .take_effects()
            .iter()
            .any(|effect| matches!(effect, chat_search::SearchEffect::Closed))
    );
}

#[test]
fn filters_render_chips_and_keyboard_navigates_results() {
    let mut state = sample_state();
    state.dispatch(chat_search::SearchAction::SetRoomFilter(Some("r1".into())));
    state.dispatch(chat_search::SearchAction::SetHasAttachment(true));
    state.dispatch(chat_search::SearchAction::SetAuthorFilter(Some(
        "maya".into(),
    )));
    state.dispatch(chat_search::SearchAction::SetDateRange {
        after_ms: Some(50_000),
        before_ms: Some(150_000),
    });
    state.dispatch(chat_search::SearchAction::SetWorkspace(Some("ws1".into())));
    let effects = state.take_effects();
    let generation = match effects.last() {
        Some(chat_search::SearchEffect::Request { generation, .. }) => *generation,
        other => panic!("expected request, got {other:?}"),
    };
    fn with_attachment(mut message: proto::Message) -> proto::Message {
        message.attachments.push(proto::Attachment {
            id: format!("att-{}", message.id),
            filename: "brief.pdf".into(),
            content_type: "application/pdf".into(),
            ..proto::Attachment::default()
        });
        message
    }

    // Provide the filtering snapshot as the current backend page.
    state.dispatch(chat_search::SearchAction::BackendResult {
        generation,
        result: Ok(SearchPage {
            hits: vec![
                SearchHit {
                    message: with_attachment(message(
                        "m1",
                        "r1",
                        "maya",
                        "design tokens from server",
                        100_000,
                    )),
                    score: 4.2,
                    room_name: "general".into(),
                    snippet: "design tokens from server".into(),
                },
                SearchHit {
                    message: with_attachment(message(
                        "m2",
                        "r1",
                        "maya",
                        "design tokens second",
                        120_000,
                    )),
                    score: 3.1,
                    room_name: "general".into(),
                    snippet: "design tokens second".into(),
                },
            ],
            next_cursor: String::new(),
            took_ms: 2,
        }),
    });
    let filter = state.filter().clone();
    assert_eq!(
        filter,
        SearchFilter {
            room_id: Some("r1".into()),
            author_id: Some("maya".into()),
            after_ms: Some(50_000),
            before_ms: Some(150_000),
            has_attachment: true,
            workspace_id: Some("ws1".into()),
        }
    );
    assert_eq!(state.results().len(), 2);
    assert!(
        state
            .results()
            .iter()
            .all(|r| r.kind == SearchKind::Message)
    );

    let mut rt = Runtime::new(state, app_view, (1280.0, 800.0), Env::new(true, 2.0));
    rt.frame(0.0);
    for key in [
        "search-filter-room",
        "search-filter-author",
        "search-filter-date",
        "search-filter-workspace",
        "search-filters-clear",
    ] {
        assert!(rt.find(key).is_some(), "missing active filter chip {key}");
    }
    // Focus the query field as a user would, then exercise navigation keys.
    let (ix, iy) = rt.find("search-input").unwrap();
    rt.pointer_down(ix, iy);
    rt.pointer_up(ix, iy);
    rt.frame(1.0 / 60.0);
    // Down moves highlight from row 0 to row 1, Up wraps back.
    rt.key(KeyEvent {
        key: Key::Down,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.active_index(), 1);
    rt.key(KeyEvent {
        key: Key::Up,
        mods: Mods::default(),
    });
    rt.key(KeyEvent {
        key: Key::Up,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.active_index(), 1, "wrap goes to last row");
    // Cmd/Ctrl+1 selects Everything (Rune delivers the shortcut as Key::Command).
    rt.key(KeyEvent {
        key: Key::Command('1'),
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.scope(), GlobalSearchScope::All);
    // Enter activates the highlighted row and emits Jump.
    rt.key(KeyEvent {
        key: Key::Enter,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert!(!rt.state.is_open());
    assert!(
        rt.state
            .take_effects()
            .iter()
            .any(|effect| matches!(effect, chat_search::SearchEffect::Jump(_)))
    );
}

#[test]
fn kit_toasts_skeletons_and_recent_card_header_render_in_real_states() {
    // Loading with existing rows renders the footer skeleton.
    let mut state = sample_state();
    state.dispatch(chat_search::SearchAction::Refresh);
    let refresh_gen = match state.take_effects().as_slice() {
        [chat_search::SearchEffect::Request { generation, .. }] => *generation,
        other => panic!("expected refresh request, got {other:?}"),
    };
    let mut rt = Runtime::new(state, app_view, (1280.0, 800.0), Env::new(true, 2.0));
    rt.frame(0.0);
    assert!(rt.find("search-loading-footer").is_some());
    assert!(rt.find("search-result-0").is_some());

    // Empty local results while backend pending renders skeleton rows.
    rt.update(|s, tx| {
        s.dispatch(chat_search::SearchAction::BackendResult {
            generation: refresh_gen,
            result: Ok(SearchPage {
                hits: vec![],
                next_cursor: String::new(),
                took_ms: 1,
            }),
        });
        s.dispatch(chat_search::SearchAction::SetQuery("zzzzzz".into()));
        tx.instant();
    });
    rt.frame(0.0);
    assert!(rt.find("search-loading").is_some());

    // Backend failure during the pending query renders the offline toast.
    let pending_gen = match rt.state.take_effects().last() {
        Some(chat_search::SearchEffect::Request { generation, .. }) => *generation,
        other => panic!("expected pending request, got {other:?}"),
    };
    rt.update(|s, tx| {
        s.dispatch(chat_search::SearchAction::BackendResult {
            generation: pending_gen,
            result: Err(chat_search::SearchError::Unavailable("offline".into())),
        });
        tx.instant();
    });
    rt.frame(0.0);
    assert!(rt.find("search-fallback-banner").is_some());

    // Validation failures render the danger toast.
    rt.update(|s, tx| {
        s.dispatch(chat_search::SearchAction::SetQuery("bad\nquery".into()));
        tx.instant();
    });
    rt.frame(0.0);
    assert!(rt.find("search-validation-error").is_some());

    // Empty query with recent rows uses the CardHeader kit row.
    let mut state = sample_state();
    state.dispatch(chat_search::SearchAction::SetRecent(vec![
        "design".into(),
        "tokens".into(),
    ]));
    state.dispatch(chat_search::SearchAction::SetQuery(String::new()));
    let mut rt = Runtime::new(state, app_view, (1280.0, 800.0), Env::new(true, 2.0));
    rt.frame(0.0);
    assert!(rt.find("search-recent-header").is_some());
    assert!(rt.find("search-recent-clear").is_some());
}

#[test]
fn mode_dropdown_opens_selects_closes_on_escape_and_outside_click() {
    use chat_search::SearchMode;

    let state = sample_state();
    assert_eq!(state.mode(), SearchMode::All);
    let mut rt = Runtime::new(state, app_view, (1280.0, 800.0), Env::new(true, 2.0));
    rt.frame(0.0);
    assert!(rt.find("search-mode").is_some());
    assert!(rt.find("search-mode-menu").is_none());
    assert!(!rt.state.mode_menu_open());

    // Open via the filter-bar trigger; menu mounts, focus moves to first option.
    let (x, y) = rt.find("search-mode").expect("mode trigger");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.state.mode_menu_open());
    assert!(rt.find("search-mode-menu").is_some());
    assert!(rt.find("search-mode-all").is_some());
    assert!(rt.find("search-mode-any").is_some());
    let elements = rt.elements();
    let trigger = elements
        .iter()
        .find(|element| element.key.as_deref() == Some("search-mode"))
        .expect("mode trigger element");
    assert_eq!(trigger.expanded, Some(true));
    assert!(
        elements
            .iter()
            .any(|element| element.key.as_deref() == Some("search-mode-all") && element.focused),
        "opening the dropdown focuses its first option"
    );

    // Choosing an option dispatches the existing SetMode action and closes the menu.
    let (x, y) = rt.find("search-mode-any").expect("any-word option");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.mode(), SearchMode::Any);
    assert!(!rt.state.mode_menu_open());
    assert!(rt.find("search-mode-menu").is_none());
    assert_eq!(
        rt.elements()
            .iter()
            .find(|element| element.key.as_deref() == Some("search-mode"))
            .and_then(|element| element.expanded),
        Some(false)
    );

    // Reopen, then Escape closes only the dropdown, not the search overlay.
    let (x, y) = rt.find("search-mode").expect("mode trigger");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.state.mode_menu_open());
    rt.key(KeyEvent {
        key: Key::Escape,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert!(!rt.state.mode_menu_open());
    assert!(rt.find("search-mode-menu").is_none());
    assert!(rt.state.is_open(), "Escape in the menu keeps search open");
    assert_eq!(rt.state.mode(), SearchMode::Any);

    // Reopen, then clicking outside dismisses the dropdown while keeping search open.
    let (x, y) = rt.find("search-mode").expect("mode trigger");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.state.mode_menu_open());
    rt.pointer_down(4.0, 4.0);
    rt.pointer_up(4.0, 4.0);
    rt.frame(1.0 / 60.0);
    assert!(!rt.state.mode_menu_open());
    assert!(rt.find("search-mode-menu").is_none());
    assert!(
        rt.state.is_open(),
        "outside click in the menu keeps search open"
    );

    // Keyboard: opening focuses the first option (All words); Return activates
    // it without touching the search overlay and returns focus to the trigger.
    let (x, y) = rt.find("search-mode").expect("mode trigger");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.state.mode_menu_open());
    rt.key(KeyEvent {
        key: Key::Enter,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.mode(), SearchMode::All);
    assert!(!rt.state.mode_menu_open());
    assert!(rt.find("search-mode-menu").is_none());
    assert_eq!(
        rt.elements()
            .into_iter()
            .find(|element| element.focused)
            .and_then(|element| element.key)
            .as_deref(),
        Some("search-mode")
    );

    // Reopen, Tab to the second option and activate it with Space.
    let (x, y) = rt.find("search-mode").expect("mode trigger");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.state.mode_menu_open());
    rt.key(KeyEvent {
        key: Key::Tab,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    let focused = rt
        .elements()
        .into_iter()
        .find(|element| element.focused)
        .and_then(|element| element.key);
    assert_eq!(focused.as_deref(), Some("search-mode-any"));
    rt.key(KeyEvent {
        key: Key::Text(" ".into()),
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.mode(), SearchMode::Any);
    assert!(!rt.state.mode_menu_open());
    assert!(rt.find("search-mode-menu").is_none());
}

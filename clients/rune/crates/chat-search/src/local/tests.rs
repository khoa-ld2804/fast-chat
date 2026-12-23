//! Local corpus indexing and ranking tests.

use chat_core::proto;
use chat_core::store::ChatStore;

use crate::model::{GlobalSearchScope, SearchDocument, SearchFilter, SearchKind, SearchMode};

use super::*;

fn docs() -> Vec<SearchDocument> {
    vec![
        SearchDocument::message(
            "message:m1",
            "design",
            "#design",
            "maya",
            "Maya Chen",
            "The rail uses surface-0 now; hover stays quiet.",
            1_000,
            false,
        ),
        SearchDocument::message(
            "message:m2",
            "design",
            "#design",
            "theo",
            "Theo Lindqvist",
            "Split surface-3 before we freeze; tokens should stay calm.",
            2_000,
            false,
        ),
        SearchDocument {
            id: "file:f1".into(),
            kind: SearchKind::File,
            title: "contrast-audit.pdf".into(),
            body: "Shared in #design by Maya Chen".into(),
            meta: Some("#design · File".into()),
            room_id: Some("design".into()),
            room_label: Some("#design".into()),
            author_id: Some("maya".into()),
            author_name: Some("Maya Chen".into()),
            file_kind: Some("file".into()),
            has_attachment: true,
            ..SearchDocument::default()
        },
        SearchDocument {
            id: "room:design".into(),
            kind: SearchKind::Room,
            title: "Design".into(),
            body: "Design critique and tokens".into(),
            meta: Some("Room".into()),
            room_id: Some("design".into()),
            room_label: Some("#design".into()),
            room_kind: Some("text".into()),
            ..SearchDocument::default()
        },
    ]
}

#[test]
fn ranks_title_and_exact_matches_above_body() {
    let index = build_search_index(docs());
    let results = search_index(&index, "contrast audit", &LocalSearchOptions::default());
    assert_eq!(results[0].id, "file:f1");
    assert_eq!(results[0].title, "contrast-audit.pdf");
    assert_eq!(results[0].meta, "#design · File");
    assert!(
        results[0]
            .snippet
            .contains("Shared in #design by Maya Chen")
    );
}

#[test]
fn empty_query_returns_nothing() {
    let index = build_search_index(docs());
    for q in ["", "   ", "?!"] {
        assert!(search_index(&index, q, &LocalSearchOptions::default()).is_empty());
    }
}

#[test]
fn all_requires_every_token_any_accepts_partial_and_fallback() {
    let index = build_search_index(docs());
    let strict = search_index(&index, "maya keyboard", &LocalSearchOptions::default());
    assert!(strict.is_empty());
    let any = search_index(
        &index,
        "maya keyboard",
        &LocalSearchOptions {
            mode: SearchMode::Any,
            ..LocalSearchOptions::default()
        },
    );
    assert!(!any.is_empty());
    assert!(any.iter().all(|r| r.id != "message:m2"));
    let fallback =
        search_index_with_fallback(&index, "maya keyboard", &LocalSearchOptions::default());
    assert_eq!(fallback.len(), any.len());
}

#[test]
fn quoted_phrase_requires_contiguous_tokens() {
    let index = build_search_index(docs());
    let hit = search_index(&index, "\"rail uses\"", &LocalSearchOptions::default());
    assert_eq!(hit.len(), 1);
    assert_eq!(hit[0].id, "message:m1");
    let miss = search_index(&index, "\"uses rail\"", &LocalSearchOptions::default());
    assert!(miss.is_empty());
}

#[test]
fn scope_filter_and_counts() {
    let index = build_search_index(docs());
    let all = search_index(&index, "design", &LocalSearchOptions::default());
    assert!(!all.is_empty());
    let counts = scope_counts(&all);
    assert_eq!(counts.all, all.len());
    assert_eq!(
        counts.all,
        counts.messages + counts.files + counts.people + counts.rooms
    );
    let files = search_index(
        &index,
        "design",
        &LocalSearchOptions {
            scope: GlobalSearchScope::Files,
            ..LocalSearchOptions::default()
        },
    );
    assert!(files.iter().all(|r| r.kind == SearchKind::File));
    assert!(!files.is_empty());
    assert!(counts.files >= files.len());
}

#[test]
fn local_filters_room_author_date_attachment() {
    let index = build_search_index(docs());
    let base = LocalSearchOptions {
        now_ms: 10_000,
        ..LocalSearchOptions::default()
    };
    let by_author = search_index(
        &index,
        "design",
        &LocalSearchOptions {
            filter: SearchFilter {
                author_id: Some("theo".into()),
                ..SearchFilter::default()
            },
            ..base.clone()
        },
    );
    assert!(by_author.iter().all(|r| r.author_id == "theo"));
    let with_att = search_index(
        &index,
        "design",
        &LocalSearchOptions {
            filter: SearchFilter {
                has_attachment: true,
                ..SearchFilter::default()
            },
            ..base.clone()
        },
    );
    assert!(with_att.iter().all(|r| r.id == "file:f1"));
    let after = search_index(
        &index,
        "surface",
        &LocalSearchOptions {
            filter: SearchFilter {
                after_ms: Some(1_500),
                ..SearchFilter::default()
            },
            ..base.clone()
        },
    );
    assert_eq!(after.len(), 1);
    assert_eq!(after[0].id, "message:m2");
    let before = search_index(
        &index,
        "surface",
        &LocalSearchOptions {
            filter: SearchFilter {
                before_ms: Some(1_500),
                ..SearchFilter::default()
            },
            ..base.clone()
        },
    );
    assert!(
        before
            .iter()
            .all(|r| r.created_at_ms.is_some_and(|t| t <= 1_500))
    );
}

#[test]
fn dedupes_document_ids_and_skips_deleted_in_store_corpus() {
    let mut docs = docs();
    docs.push(docs[0].clone());
    let index = build_search_index(docs);
    assert_eq!(index.len(), 4);

    let mut store = ChatStore::default();
    store.upsert_room(proto::Room {
        id: "r1".into(),
        kind: proto::RoomKind::Group as i32,
        name: "general".into(),
        topic: "General chat".into(),
        workspace_id: "ws1".into(),
        ..proto::Room::default()
    });
    let mut live = proto::Message {
        id: "m1".into(),
        room_id: "r1".into(),
        room_seq: 1,
        sender_id: "u1".into(),
        text: "hello searchable".into(),
        created_at: Some(prost_types::Timestamp {
            seconds: 5,
            nanos: 0,
        }),
        ..proto::Message::default()
    };
    live.attachments.push(proto::Attachment {
        id: "a1".into(),
        filename: "shot.png".into(),
        content_type: "image/png".into(),
        ..proto::Attachment::default()
    });
    let deleted = proto::Message {
        id: "m2".into(),
        room_id: "r1".into(),
        room_seq: 2,
        sender_id: "u1".into(),
        text: "deleted zebra".into(),
        deleted_at: Some(prost_types::Timestamp {
            seconds: 6,
            nanos: 0,
        }),
        ..proto::Message::default()
    };
    store.set_history("r1", vec![live, deleted]);
    let users = vec![proto::User {
        id: "u1".into(),
        display_name: "Maya Chen".into(),
        handle: "maya".into(),
        ..proto::User::default()
    }];
    let docs = documents_from_store(&store, &users);
    let index = build_search_index(docs);
    assert!(search_index(&index, "zebra", &LocalSearchOptions::default()).is_empty());
    let hit = search_index(&index, "hello", &LocalSearchOptions::default());
    assert_eq!(hit[0].id, "message:m1");
    assert_eq!(hit[0].title, "Maya Chen");
    assert_eq!(hit[0].time, "just now");
    let files = search_index(&index, "shot", &LocalSearchOptions::default());
    assert!(
        files
            .iter()
            .any(|r| r.id == "file:a1" && r.file_kind.as_deref() == Some("image"))
    );
    let people = search_index(&index, "maya", &LocalSearchOptions::default());
    assert!(
        people
            .iter()
            .any(|r| r.id == "person:u1" && r.kind == SearchKind::Person)
    );
    let rooms = search_index(&index, "general", &LocalSearchOptions::default());
    assert!(
        rooms
            .iter()
            .any(|r| r.id == "room:r1" && r.title == "general")
    );
}

#[test]
fn local_index_flattens_markdown_and_folds_uppercase_accents() {
    let mut store = ChatStore::new();
    store.set_rooms([proto::Room {
        id: "r1".into(),
        name: "general".into(),
        workspace_id: "ws1".into(),
        ..proto::Room::default()
    }]);
    let md = proto::Message {
        id: "m1".into(),
        room_id: "r1".into(),
        room_seq: 1,
        sender_id: "u1".into(),
        text: "## CAFÉ notes\n\n**bold** [link](https://example.com) and `indent`".into(),
        created_at: Some(prost_types::Timestamp {
            seconds: 5,
            nanos: 0,
        }),
        ..proto::Message::default()
    };
    let empty_plain = proto::Message {
        id: "m2".into(),
        room_id: "r1".into(),
        room_seq: 2,
        sender_id: "u1".into(),
        text: "** **".into(),
        created_at: Some(prost_types::Timestamp {
            seconds: 6,
            nanos: 0,
        }),
        ..proto::Message::default()
    };
    store.set_history("r1", vec![md, empty_plain]);
    let docs = documents_from_store(&store, &[]);
    let msg_doc = docs
        .iter()
        .find(|d| d.id == "message:m1")
        .expect("message indexed");
    assert_eq!(
        msg_doc.body, "CAFÉ notes bold link and indent",
        "raw Markdown must be flattened before indexing"
    );
    assert!(
        !docs.iter().any(|d| d.id == "message:m2"),
        "empty plain docs omitted"
    );
    assert!(msg_doc.body.contains("CAFÉ"));
    assert!(!msg_doc.body.contains("**"));
    assert!(!msg_doc.body.contains("https://example.com"));

    let index = build_search_index(docs);
    let cafe = search_index(&index, "café", &LocalSearchOptions::default());
    assert_eq!(cafe.len(), 1);
    assert_eq!(cafe[0].id, "message:m1");
    let any = search_index(&index, "CAFÉ", &LocalSearchOptions::default());
    assert_eq!(any.len(), 1);
}

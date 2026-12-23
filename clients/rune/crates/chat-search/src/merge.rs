//! Backend hit → result conversion and local/corpus merge semantics.
//!
//! Mirrors `clients/web/src/data/search/hit-results.ts`: server message hits
//! lead the merged list; local non-message rows (files, forum/docs, people,
//! rooms) stay appended and deduped. While the backend has not answered for
//! the current query (in flight or unavailable), the controller shows the
//! fully local result set, including locally loaded messages.

use chat_core::proto;

use crate::model::{
    SNIPPET_RUNES, SearchHit, SearchKind, SearchResult, author_name_map, timestamp_ms,
};
use crate::text::{make_snippet, plain_text_from_markdown, relative_time_label};

/// Room display label for a backend hit (web `roomLabelFor`).
pub fn room_label_for_hit(hit: &SearchHit) -> String {
    let raw = if hit.room_name.trim().is_empty() {
        hit.message.room_id.as_str()
    } else {
        hit.room_name.trim()
    };
    if raw.is_empty() {
        return String::new();
    }
    if raw.starts_with('#') || raw.starts_with('@') {
        return raw.to_owned();
    }
    let room_id = hit.message.room_id.as_str();
    if room_id.starts_with("dm-") {
        format!("@{raw}")
    } else {
        format!("#{raw}")
    }
}

/// Convert one backend message hit into a unified search result row.
pub fn search_result_from_hit(
    hit: &SearchHit,
    users: &[proto::User],
    terms: &[String],
    now_ms: i64,
) -> SearchResult {
    let message = &hit.message;
    let names = author_name_map(users);
    let author_name = names
        .get(&message.sender_id)
        .cloned()
        .unwrap_or_else(|| "Unknown member".to_owned());
    let plain = plain_text_from_markdown(&message.text);
    let snippet = if hit.snippet.trim().is_empty() {
        make_snippet(&plain, terms, SNIPPET_RUNES)
    } else {
        hit.snippet.split_whitespace().collect::<Vec<_>>().join(" ")
    };
    let room_label = room_label_for_hit(hit);
    let created_at_ms = timestamp_ms(message.created_at.as_ref());
    let id = if message.id.starts_with("message:") {
        message.id.clone()
    } else {
        format!("message:{}", message.id)
    };
    SearchResult {
        id,
        kind: SearchKind::Message,
        title: author_name.clone(),
        snippet,
        meta: room_label.clone(),
        score: hit.score,
        terms: terms.to_vec(),
        room_id: message.room_id.clone(),
        room_label,
        author_id: message.sender_id.clone(),
        author_name: Some(author_name),
        text: plain,
        time: relative_time_label(created_at_ms, now_ms),
        created_at_ms,
        message_id: Some(message.id.clone()),
        file_kind: None,
        room_kind: None,
        tags: Vec::new(),
    }
}

/// Merge backend message hits with local corpus results.
///
/// Backend hits come first in backend score order; local non-message rows are
/// appended, skipping any row id already present (including duplicate server
/// hits). Local message rows are dropped once the backend result is active,
/// matching the web `mergeMessageHitResults` contract.
pub fn merge_results(
    server_hits: &[SearchHit],
    local_results: Vec<SearchResult>,
    users: &[proto::User],
    terms: &[String],
    now_ms: i64,
) -> Vec<SearchResult> {
    let mut merged = Vec::<SearchResult>::new();
    let mut seen = std::collections::HashSet::<String>::new();
    for hit in server_hits {
        let result = search_result_from_hit(hit, users, terms, now_ms);
        if seen.insert(result.id.clone()) {
            merged.push(result);
        }
    }
    for result in local_results {
        if result.kind == SearchKind::Message || !seen.insert(result.id.clone()) {
            continue;
        }
        merged.push(result);
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::SearchDocument;

    fn hit(id: &str, room_id: &str, room_name: &str, text: &str, score: f64) -> SearchHit {
        SearchHit {
            message: proto::Message {
                id: id.into(),
                room_id: room_id.into(),
                sender_id: "u1".into(),
                text: text.into(),
                created_at: Some(prost_types::Timestamp {
                    seconds: 100,
                    nanos: 0,
                }),
                ..proto::Message::default()
            },
            score,
            room_name: room_name.into(),
            snippet: "design **tokens**".into(),
        }
    }

    fn user() -> proto::User {
        proto::User {
            id: "u1".into(),
            display_name: "Maya Chen".into(),
            ..proto::User::default()
        }
    }

    #[test]
    fn maps_hit_to_result_row() {
        let users = vec![user()];
        let terms = vec!["design".into(), "tokens".into()];
        let result = search_result_from_hit(
            &hit("m1", "r1", "general", "design **tokens**", 3.5),
            &users,
            &terms,
            100_000,
        );
        assert_eq!(result.id, "message:m1");
        assert_eq!(result.kind, SearchKind::Message);
        assert_eq!(result.title, "Maya Chen");
        assert_eq!(result.meta, "#general");
        assert_eq!(result.room_label, "#general");
        assert_eq!(result.snippet, "design **tokens**");
        assert_eq!(result.text, "design tokens");
        assert_eq!(result.score, 3.5);
        assert_eq!(result.message_id.as_deref(), Some("m1"));
        assert_eq!(result.created_at_ms, Some(100_000));
        assert_eq!(result.time, "just now");
    }

    #[test]
    fn dm_and_unknown_room_labels() {
        let mut h = hit("m2", "dm-1", "Maya", "hi", 1.0);
        assert_eq!(room_label_for_hit(&h), "@Maya");
        h.room_name = "#already".into();
        assert_eq!(room_label_for_hit(&h), "#already");
        h.room_name.clear();
        assert_eq!(room_label_for_hit(&h), "@dm-1");
        let mut h = hit("m3", "r1", "", "hi", 1.0);
        h.message.room_id.clear();
        assert_eq!(room_label_for_hit(&h), "");
    }

    #[test]
    fn falls_back_to_snippet_when_hit_snippet_empty() {
        let mut h = hit("m1", "r1", "general", "unmatched words", 1.0);
        h.snippet.clear();
        let result = search_result_from_hit(&h, &[], &["zzz".into()], 0);
        assert!(result.snippet.contains("unmatched words"));
    }

    #[test]
    fn merges_server_first_dedupes_and_drops_local_messages() {
        let users = vec![user()];
        let terms = vec!["design".into()];
        let local = vec![
            SearchResult {
                id: "message:local".into(),
                kind: SearchKind::Message,
                title: "Local".into(),
                snippet: "design".into(),
                meta: "#general".into(),
                score: 99.0,
                terms: vec!["design".into()],
                room_id: "r1".into(),
                room_label: "#general".into(),
                author_id: "u1".into(),
                author_name: Some("Maya Chen".into()),
                text: "design local".into(),
                time: "just now".into(),
                created_at_ms: Some(1),
                message_id: Some("local".into()),
                file_kind: None,
                room_kind: None,
                tags: vec![],
            },
            SearchResult {
                id: "file:a1".into(),
                kind: SearchKind::File,
                title: "design.png".into(),
                snippet: "design.png".into(),
                meta: "#general · Image".into(),
                score: 10.0,
                terms: vec!["design".into()],
                room_id: "r1".into(),
                room_label: "#general".into(),
                author_id: String::new(),
                author_name: None,
                text: "design.png".into(),
                time: String::new(),
                created_at_ms: None,
                message_id: None,
                file_kind: Some("image".into()),
                room_kind: None,
                tags: vec![],
            },
            SearchResult {
                id: "message:dup".into(),
                kind: SearchKind::Message,
                title: "Dup".into(),
                snippet: String::new(),
                meta: String::new(),
                score: 0.0,
                terms: vec![],
                room_id: String::new(),
                room_label: String::new(),
                author_id: String::new(),
                author_name: None,
                text: String::new(),
                time: String::new(),
                created_at_ms: None,
                message_id: None,
                file_kind: None,
                room_kind: None,
                tags: vec![],
            },
        ];
        let server = vec![
            hit("dup", "r1", "general", "design one", 8.0),
            hit("dup", "r1", "general", "design one", 8.0),
            hit("m2", "r1", "general", "design two", 4.0),
        ];
        let merged = merge_results(&server, local, &users, &terms, 100_000);
        let ids: Vec<&str> = merged.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, vec!["message:dup", "message:m2", "file:a1"]);
        assert!(merged.iter().all(|r| r.id != "message:local"));
        assert!(merged[0].score >= merged[1].score);
    }

    #[test]
    fn local_document_shape_conversion_parity() {
        let doc = SearchDocument::message(
            "message:m9",
            "r1",
            "#general",
            "u1",
            "Maya Chen",
            "hi",
            1,
            false,
        );
        assert_eq!(doc.message_id.as_deref(), Some("m9"));
        assert_eq!(doc.kind, SearchKind::Message);
    }
}

//! Result formatting helpers and labels derived from indexed documents.

use crate::model::{SearchDocument, SearchKind, SearchResult};
use crate::text::{make_local_snippet, relative_time_label};

use super::index::IndexedDoc;

pub(super) fn file_kind_label(kind: &str) -> &'static str {
    match kind {
        "image" => "Image",
        "voice" => "Voice note",
        _ => "File",
    }
}

pub(super) fn room_kind_label(kind: &str) -> &'static str {
    match kind {
        "direct" => "Direct message",
        "forum" => "Forum",
        "document" => "Document",
        "voice" => "Voice room",
        _ => "Room",
    }
}

fn default_meta(doc: &SearchDocument) -> String {
    let room = doc.room_label.clone().unwrap_or_default();
    let room = room.trim();
    let join = |extra: &str| {
        if room.is_empty() {
            extra.to_owned()
        } else {
            format!("{room} · {extra}")
        }
    };
    match doc.kind {
        SearchKind::File => join(file_kind_label(doc.file_kind.as_deref().unwrap_or("file"))),
        SearchKind::ForumComment => join("Comment"),
        SearchKind::Document => join("Document"),
        SearchKind::Person => {
            if !room.is_empty() {
                room.to_owned()
            } else {
                doc.author_name
                    .clone()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "Person".to_owned())
            }
        }
        SearchKind::Room => room_kind_label(doc.room_kind.as_deref().unwrap_or("text")).to_owned(),
        _ => room.to_owned(),
    }
}
pub(super) fn to_result(
    indexed: &IndexedDoc,
    terms: &[String],
    score: f64,
    now_ms: i64,
) -> SearchResult {
    let doc = &indexed.doc;
    let base_snippet = doc
        .snippet
        .as_deref()
        .filter(|s| !s.is_empty())
        .or_else(|| (!doc.body.is_empty()).then_some(doc.body.as_str()))
        .unwrap_or("");
    let snippet = if base_snippet.is_empty() {
        String::new()
    } else {
        make_local_snippet(base_snippet, terms)
    };
    SearchResult {
        id: doc.id.clone(),
        kind: doc.kind,
        title: doc.title.clone(),
        snippet,
        meta: doc.meta.clone().unwrap_or_else(|| default_meta(doc)),
        score,
        terms: terms.to_vec(),
        room_id: doc.room_id.clone().unwrap_or_default(),
        room_label: doc.room_label.clone().unwrap_or_default(),
        author_id: doc.author_id.clone().unwrap_or_default(),
        author_name: doc.author_name.clone(),
        text: doc.text.clone().unwrap_or_else(|| {
            if doc.kind == SearchKind::Message {
                doc.body.clone()
            } else {
                String::new()
            }
        }),
        time: relative_time_label(doc.created_at_ms, now_ms),
        created_at_ms: doc.created_at_ms,
        message_id: doc.message_id.clone(),
        file_kind: doc.file_kind.clone(),
        room_kind: doc.room_kind.clone(),
        tags: doc.tags.clone(),
    }
}

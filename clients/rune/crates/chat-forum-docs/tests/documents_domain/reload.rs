use super::*;

#[test]
fn reload_latest_preserves_read_mode_and_recovers_equal_revision() {
    let mut s = loaded(4);
    assert_eq!(s.mode, DocumentMode::Read);
    s.status = DocumentSaveStatus::Conflict;
    assert!(s.reload_latest(record("doc-1", "Recovered", "body", 4)));
    assert_eq!(s.mode, DocumentMode::Read);
    assert_eq!(s.status, DocumentSaveStatus::Idle);
    assert_eq!(s.title_edit.text, "Recovered");
    assert!(!s.reload_latest(record("doc-1", "Older", "old", 3)));
    assert_eq!(s.revision, 4);
}

#[test]
fn document_tree_filters_non_document_rooms() {
    let doc_room = |id: &str, kind: i32| chat_forum_docs::proto::Room {
        id: id.into(),
        kind,
        name: id.into(),
        ..Default::default()
    };
    let doc = chat_forum_docs::proto::RoomKind::Document as i32;
    let tree = DocumentTree::from_rooms(&[
        doc_room("doc-1", doc),
        doc_room("chat-1", 0),
        doc_room("doc-2", doc),
    ]);
    assert_eq!(tree.nodes().count(), 2);
    assert!(tree.node("doc-1").is_some());
    assert!(tree.node("chat-1").is_none());

    let mut tree = DocumentTree::from_rooms(&[doc_room("doc-1", doc)]);
    tree.sync_rooms(&[doc_room("doc-1", doc), doc_room("chat-1", 0)]);
    assert!(tree.node("doc-1").is_some());
    assert!(tree.node("chat-1").is_none());
    tree.sync_rooms(&[doc_room("chat-1", 0)]);
    assert!(tree.node("doc-1").is_none());

    let mut ws = chat_forum_docs::ForumDocsState::new("forum-1", "doc-1");
    ws.documents.tree.select("doc-1");
    ws.reload_tree(&[doc_room("doc-1", doc), doc_room("chat-1", 0)]);
    assert!(ws.documents.tree.node("doc-1").is_some());
    assert!(ws.documents.tree.node("chat-1").is_none());
    assert_eq!(ws.documents.tree.selected_id.as_deref(), Some("doc-1"));
}

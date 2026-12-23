use super::*;

#[test]
fn document_tree_layout_moves_and_cycle_prevention() {
    let rooms = vec![
        chat_forum_docs::proto::Room {
            id: "doc-a".into(),
            kind: chat_forum_docs::proto::RoomKind::Document as i32,
            name: "Design".into(),
            ..Default::default()
        },
        chat_forum_docs::proto::Room {
            id: "doc-b".into(),
            kind: chat_forum_docs::proto::RoomKind::Document as i32,
            name: "Roadmap".into(),
            ..Default::default()
        },
    ];
    let mut tree = DocumentTree::from_rooms(&rooms);
    assert_eq!(tree.root_ids(), &["doc-a".to_owned(), "doc-b".to_owned()]);
    let folder = tree.create_folder("Specs").unwrap();
    tree.move_node("doc-a", Some(&folder), 0).unwrap();
    tree.toggle_collapsed(&folder);
    let rows: Vec<SidebarRow> = tree.sidebar_rows();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].id, "doc-b");
    assert!(matches!(rows[1].kind, DocumentNodeKind::Folder));
    assert!(rows[1].collapsed);
    tree.toggle_collapsed(&folder);
    assert_eq!(
        tree.sidebar_rows()
            .iter()
            .map(|r| (r.title.as_str(), r.depth))
            .collect::<Vec<_>>(),
        vec![("Roadmap", 0), ("Specs", 0), ("Design", 1)]
    );

    // Cycle: moving the folder under a descendant is rejected.
    let nested = tree.create_folder_in(Some(&folder), "Nested").unwrap();
    assert_eq!(
        tree.move_node(&folder, Some(&nested), 0)
            .unwrap_err()
            .reason,
        "move_cycle"
    );
    assert_eq!(
        tree.move_node(&folder, Some(&folder), 0)
            .unwrap_err()
            .reason,
        "move_cycle"
    );
    // A document cannot be a parent.
    assert_eq!(
        tree.move_node(&folder, Some("doc-b"), 0)
            .unwrap_err()
            .reason,
        "invalid_move"
    );
    // Move to root and rename local folder.
    tree.move_node(&folder, None, 0).unwrap();
    assert_eq!(tree.root_ids()[0], folder);
    tree.rename_node(&folder, "Sections").unwrap();
    assert_eq!(tree.node(&folder).unwrap().title, "Sections");

    // Sync from server prunes missing room node but preserves local folders.
    tree.sync_rooms(&[rooms[1].clone()]);
    assert!(tree.node("doc-a").is_none());
    assert!(tree.node(&folder).is_some());
    assert_eq!(DocumentTree::from_rooms(&rooms).nodes().count(), 2);
}

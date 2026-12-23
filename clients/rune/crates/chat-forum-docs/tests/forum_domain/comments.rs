use super::*;

#[test]
fn replies_nested_tree_and_depth_limit() {
    let mut s = state();
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 0, 0))], None, true);

    // Root comment via optimistic flow.
    let root_draft = ForumCommentDraft {
        client_comment_id: new_client_id(1_700_000_000_000, 10),
        post_id: "p1".into(),
        parent_id: None,
        body_markdown: "root reply".into(),
    };
    let req = s.begin_create_comment(root_draft.clone()).unwrap().unwrap();
    assert_eq!(req.post_id, "p1");
    assert_eq!(s.post("p1").unwrap().comment_count, 1);
    assert!(
        s.begin_create_comment(root_draft.clone())
            .unwrap()
            .is_none()
    );
    let root_server = comment(&root_draft.client_comment_id, "srv-root", "p1", None, 1);
    assert!(s.ack_create_comment(&root_draft.client_comment_id, root_server));
    assert_eq!(s.post("p1").unwrap().comment_count, 1);
    assert!(s.comment("p1", "srv-root").is_some());

    // Build a chain to the max depth 8.
    let mut parent = "srv-root".to_owned();
    let mut last_client = String::new();
    for depth in 2..=8u32 {
        let client_id = new_client_id(1_700_000_000_000, 100 + u64::from(depth));
        let draft = ForumCommentDraft {
            client_comment_id: client_id.clone(),
            post_id: "p1".into(),
            parent_id: Some(parent.clone()),
            body_markdown: format!("depth {depth}"),
        };
        if depth == 2 {
            // Fail flow: removes pending subtree.
            s.begin_create_comment(draft.clone()).unwrap().unwrap();
            let pending_id = format!("pending:{client_id}");
            assert!(s.comment("p1", &pending_id).is_some());
            assert!(s.fail_create_comment(
                &client_id,
                Some(chat_forum_docs::DomainError::new(
                    chat_forum_docs::ErrorCode::Unavailable,
                    "rpc_unavailable",
                ))
            ));
            assert!(s.comment("p1", &pending_id).is_none());
            assert_eq!(s.post("p1").unwrap().comment_count, 1);
        }
        s.begin_create_comment(draft).unwrap().unwrap();
        let id = format!("srv-c{depth}");
        let parent_depth = depth - 1;
        assert!(s.ack_create_comment(
            &client_id,
            comment(&client_id, &id, "p1", Some(&parent), depth)
        ));
        assert_eq!(s.comment("p1", &id).unwrap().depth, depth);
        let parent_comment = s.comment("p1", &parent).unwrap();
        assert_eq!(parent_depth, parent_comment.depth);
        parent = id;
        last_client = client_id;
    }
    assert!(!last_client.is_empty());
    // A reply to depth 8 is rejected before mutation.
    let too_deep = ForumCommentDraft {
        client_comment_id: new_client_id(1_700_000_000_000, 999),
        post_id: "p1".into(),
        parent_id: Some(parent.clone()),
        body_markdown: "too deep".into(),
    };
    let err = s.begin_create_comment(too_deep).unwrap_err();
    assert_eq!(err.reason, "max_depth_exceeded");
    assert_eq!(err.limit, Some(8));

    // Unknown parent and empty bodies.
    let missing_parent = ForumCommentDraft {
        client_comment_id: new_client_id(1_700_000_000_000, 1000),
        post_id: "p1".into(),
        parent_id: Some("missing".into()),
        body_markdown: "x".into(),
    };
    assert_eq!(
        s.begin_create_comment(missing_parent).unwrap_err().reason,
        "comment_not_found"
    );
    let empty = ForumCommentDraft {
        client_comment_id: new_client_id(1_700_000_000_000, 1001),
        post_id: "p1".into(),
        parent_id: None,
        body_markdown: "   ".into(),
    };
    assert_eq!(
        s.begin_create_comment(empty).unwrap_err().reason,
        "comment_body_empty"
    );
}

#[test]
fn comment_page_merge_and_paginated_loader() {
    let mut s = state();
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 0, 0))], None, true);
    let (added, cursor) = s.apply_comments_page(
        "p1",
        None,
        vec![
            comment("c1", "r1", "p1", None, 1),
            comment("c2", "r2", "p1", None, 1),
        ],
        Some("next".into()),
    );
    assert_eq!(added, 2);
    assert_eq!(cursor.as_deref(), Some("next"));
    assert_eq!(s.thread("p1").unwrap().next_cursor(None), Some("next"));
    // Direct replies keyed by parent; removed cursor when None.
    let (added, cursor) = s.apply_comments_page(
        "p1",
        Some("r1"),
        vec![comment("c3", "c1", "p1", Some("r1"), 2)],
        None,
    );
    assert_eq!(added, 1);
    assert!(cursor.is_none());
    assert_eq!(
        s.thread("p1")
            .unwrap()
            .children(Some("r1"))
            .iter()
            .map(|c| c.id.as_str())
            .collect::<Vec<_>>(),
        vec!["c1"]
    );

    // Loader paginates roots then replies via cursor and stops on repeated cursor.
    let calls: Rc<RefCell<Vec<CommentPageRequest>>> = Rc::new(RefCell::new(Vec::new()));
    let mut fetch = |req: &CommentPageRequest| -> chat_forum_docs::DomainResult<CommentPage> {
        calls.borrow_mut().push(req.clone());
        match req.parent_id.as_deref() {
            None if req.cursor.is_none() => Ok(CommentPage {
                comments: vec![
                    {
                        let mut c = comment("c1", "r1", "p1", None, 1);
                        c.reply_count = 2;
                        c
                    },
                    {
                        let mut c = comment("c2", "r2", "p1", None, 1);
                        c.reply_count = 1;
                        c
                    },
                ],
                next_cursor: Some("root-page-2".into()),
            }),
            None => Ok(CommentPage {
                comments: vec![{
                    let mut c = comment("c3", "r3", "p1", None, 1);
                    c.reply_count = 1;
                    c
                }],
                next_cursor: None,
            }),
            Some("r1") => Ok(CommentPage {
                comments: vec![
                    comment("cc1", "c1", "p1", Some("r1"), 2),
                    comment("cc2", "c2", "p1", Some("r1"), 2),
                ],
                next_cursor: None,
            }),
            Some("r2") => Ok(CommentPage {
                comments: vec![{
                    let mut c = comment("cc3", "c3", "p1", Some("r2"), 2);
                    c.reply_count = 1;
                    c
                }],
                next_cursor: None,
            }),
            Some("c3") => Ok(CommentPage {
                comments: vec![comment("cc4", "c4", "p1", Some("c3"), 3)],
                next_cursor: None,
            }),
            _ => Ok(CommentPage {
                comments: vec![],
                next_cursor: None,
            }),
        }
    };
    let thread = load_comment_thread("p1", &mut fetch).unwrap();
    assert_eq!(thread.root_ids, vec!["r1", "r2", "r3"]);
    assert_eq!(
        thread.children_by_parent_id.get("r1").unwrap(),
        &vec!["c1".to_owned(), "c2".to_owned()]
    );
    assert_eq!(
        thread.children_by_parent_id.get("r2").unwrap(),
        &vec!["c3".to_owned()]
    );
    assert_eq!(
        thread.children_by_parent_id.get("c3").unwrap(),
        &vec!["c4".to_owned()]
    );
    let requests = calls.borrow();
    assert!(
        requests
            .iter()
            .any(|r| r.parent_id.as_deref() == Some("r2"))
    );
    assert!(requests.iter().filter(|r| r.parent_id.is_none()).count() == 2);

    // Builder cursor-loop guard: constant next_cursor terminates.
    let mut builder = CommentTreeBuilder::new("p1");
    let first = builder.next_request().unwrap();
    assert_eq!(first.limit, 100);
    builder
        .apply_page(CommentPage {
            comments: vec![comment("cx", "rx", "p1", None, 1)],
            next_cursor: Some("same".into()),
        })
        .unwrap();
    let second = builder.next_request().unwrap();
    assert_eq!(second.cursor.as_deref(), Some("same"));
    builder
        .apply_page(CommentPage {
            comments: vec![],
            next_cursor: Some("same".into()),
        })
        .unwrap();
    assert!(builder.next_request().is_none());

    // Loader cache + generation invalidation.
    let mut loader = ForumCommentLoader::new();
    let observed = loader.generation();
    let mut simple = |_req: &CommentPageRequest| {
        Ok(CommentPage {
            comments: vec![comment("c1", "r1", "p1", None, 1)],
            next_cursor: None,
        })
    };
    let loaded = loader.load("p1", &mut simple).unwrap().unwrap();
    assert_eq!(loaded.root_ids, vec!["r1"]);
    assert!(loader.cached("p1").is_some());
    // Stale commit rejected after invalidation.
    loader.invalidate(Some("p1"));
    assert!(loader.cached("p1").is_none());
    assert!(!loader.commit("p1", loaded, observed));
    let current = loader.generation();
    assert!(loader.commit("p1", ForumCommentThread::default(), current));
}

#[test]
fn connectors_visual_depth_collapse_and_continue_thread() {
    let mut s = state();
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 0, 0))], None, true);
    s.apply_comments_page(
        "p1",
        None,
        vec![
            {
                let mut c = comment("c0", "r1", "p1", None, 1);
                c.reply_count = 1;
                c
            },
            {
                let mut c = comment("c1", "r2", "p1", None, 1);
                c.reply_count = 0;
                c
            },
        ],
        None,
    );
    for depth in 2..=4u32 {
        let parent = if depth == 2 {
            "r1".to_owned()
        } else {
            format!("d{}", depth - 1)
        };
        s.apply_comments_page(
            "p1",
            Some(&parent),
            vec![{
                let mut c = comment(
                    &format!("cc{depth}"),
                    &format!("d{depth}"),
                    "p1",
                    Some(&parent),
                    depth,
                );
                c.reply_count = if depth < 4 { 1 } else { 0 };
                c
            }],
            None,
        );
    }
    let connectors = thread_connectors(&s, "p1");
    let by_id: std::collections::BTreeMap<_, _> = connectors
        .into_iter()
        .map(|c| (c.comment_id.clone(), c))
        .collect();
    assert_eq!(by_id["r1"].indent_levels, 0);
    assert!(!by_id["r1"].flat);
    assert_eq!(by_id["r1"].connector_lanes, 1);
    assert_eq!(by_id["d2"].indent_levels, 1);
    assert_eq!(by_id["d3"].indent_levels, 2);
    assert_eq!(by_id["d4"].indent_levels, 3);
    assert!(by_id["d4"].flat);

    // Depth-4 node with children gets "Continue thread" metadata.
    s.apply_comments_page(
        "p1",
        Some("d4"),
        vec![comment("cc5", "d5", "p1", Some("d4"), 5)],
        None,
    );
    let connectors = thread_connectors(&s, "p1");
    let d4 = connectors.iter().find(|c| c.comment_id == "d4").unwrap();
    assert!(d4.flat);
    assert!(d4.has_continue_thread);
    assert_eq!(d4.indent_levels, 3);

    // Collapse r1 hides descendants and reports hidden count.
    s.dispatch(ForumAction::ToggleCollapse("r1".into()));
    let connectors = thread_connectors(&s, "p1");
    let r1 = connectors.iter().find(|c| c.comment_id == "r1").unwrap();
    assert!(r1.collapsed);
    assert!(r1.visible_child_ids.is_empty());
    assert_eq!(r1.hidden_reply_count, 4);
    assert!(!connectors.iter().any(|c| c.comment_id == "d2"));

    // Expand restores.
    s.dispatch(ForumAction::ToggleCollapse("r1".into()));
    assert!(
        thread_connectors(&s, "p1")
            .iter()
            .any(|c| c.comment_id == "d5")
    );
}

use super::*;

#[test]
fn create_post_ack_fail_and_validation_errors() {
    let mut s = state();
    let draft = ForumPostDraft {
        client_post_id: new_client_id(1_700_000_000_000, 1),
        title: "Hello".into(),
        body_markdown: "body".into(),
        tags: vec!["idea".into()],
    };
    let pending_id = format!("pending:{}", draft.client_post_id);
    s.begin_create_post(draft.clone()).unwrap().unwrap();
    assert_eq!(s.posts[0].id, pending_id);
    assert_eq!(s.pending_posts.len(), 1);

    let mut server = proto_post("srv-1", 0, 0);
    server.client_post_id = draft.client_post_id.clone();
    server.title = "Hello".into();
    server.body = "body".into();
    server.author_id = "u-alex".into();
    assert!(s.ack_create_post(&draft.client_post_id, ForumPost::from(server)));
    assert_eq!(s.posts.len(), 1);
    assert_eq!(s.posts[0].id, "srv-1");
    assert!(s.pending_posts.is_empty());

    // Failure removes optimistic post.
    let draft2 = ForumPostDraft {
        client_post_id: new_client_id(1_700_000_000_000, 2),
        title: "Will fail".into(),
        body_markdown: "".into(),
        tags: vec![],
    };
    s.begin_create_post(draft2.clone()).unwrap().unwrap();
    assert_eq!(s.posts.len(), 2);
    assert!(s.fail_create_post(
        &draft2.client_post_id,
        Some(chat_forum_docs::DomainError::invalid("post_body_invalid"))
    ));
    assert_eq!(s.posts.len(), 1);
    assert_eq!(s.error.as_ref().unwrap().reason, "post_body_invalid");

    // Validation mirrors docs/10 §3.5.
    let bad_title = ForumPostDraft {
        client_post_id: new_client_id(1_700_000_000_000, 3),
        title: "a".repeat(161),
        body_markdown: "".into(),
        tags: vec![],
    };
    assert_eq!(
        s.begin_create_post(bad_title).unwrap_err().reason,
        "post_title_too_long"
    );
    let bad_body = ForumPostDraft {
        client_post_id: new_client_id(1_700_000_000_000, 4),
        title: "ok".into(),
        body_markdown: "x".repeat(10_001),
        tags: vec![],
    };
    assert_eq!(
        s.begin_create_post(bad_body).unwrap_err().reason,
        "post_body_too_long"
    );
    let bad_tag = ForumPostDraft {
        client_post_id: new_client_id(1_700_000_000_000, 5),
        title: "ok".into(),
        body_markdown: "".into(),
        tags: vec!["has space".into()],
    };
    assert_eq!(
        s.begin_create_post(bad_tag).unwrap_err().reason,
        "invalid_tag"
    );
    let bad_id = ForumPostDraft {
        client_post_id: "not-a-uuid".into(),
        title: "ok".into(),
        body_markdown: "".into(),
        tags: vec![],
    };
    assert_eq!(
        s.begin_create_post(bad_id).unwrap_err().reason,
        "invalid_id"
    );
}

#[test]
fn delete_post_permissions_tombstone_and_comments_kept() {
    let mut s = state();
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 2, 0))], None, true);
    s.apply_comments_page("p1", None, vec![comment("c1", "cm1", "p1", None, 1)], None);

    // Another author's post cannot be deleted without moderator rights.
    let err = s.begin_delete_post("p1").unwrap_err();
    assert_eq!(err.code, chat_forum_docs::ErrorCode::PermissionDenied);
    assert_eq!(err.reason, "not_allowed");

    s.can_moderate = true;
    let req = s.begin_delete_post("p1").unwrap().unwrap();
    assert_eq!(req.post_id, "p1");
    let post = s.post("p1").unwrap();
    assert!(post.is_deleted());
    assert!(post.title.is_empty());
    assert!(post.body_markdown.is_empty());
    assert!(s.thread("p1").map(|t| !t.is_empty()).unwrap_or(false));
    // Idempotent second delete returns no new request.
    assert!(s.begin_delete_post("p1").unwrap().is_none());
    // Unknown post.
    assert_eq!(
        s.begin_delete_post("nope").unwrap_err().reason,
        "post_not_found"
    );
}

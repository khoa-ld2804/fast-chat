use super::*;

struct MockForumRpc {
    deleted_post_ids: Rc<RefCell<Vec<String>>>,
    deleted_comment_ids: Rc<RefCell<Vec<String>>>,
    server_comments: Vec<proto::ForumComment>,
    fail_mutations: bool,
}

impl chat_forum_docs::forum::controller::ForumRpcClient for MockForumRpc {
    async fn list_posts(
        &self,
        _room_id: &str,
        _sort: chat_forum_docs::ForumPostSort,
        _cursor: Option<&str>,
        _limit: u32,
    ) -> chat_forum_docs::DomainResult<proto::ListForumPostsResponse> {
        Ok(proto::ListForumPostsResponse::default())
    }
    async fn create_post(
        &self,
        _room_id: &str,
        _draft: &ForumPostDraft,
    ) -> chat_forum_docs::DomainResult<proto::ForumPost> {
        Ok(proto::ForumPost::default())
    }
    async fn delete_post(
        &self,
        _post_id: &str,
        client_request_id: &str,
    ) -> chat_forum_docs::DomainResult<proto::ForumPost> {
        self.deleted_post_ids
            .borrow_mut()
            .push(client_request_id.to_owned());
        if self.fail_mutations {
            Err(chat_forum_docs::DomainError::new(
                chat_forum_docs::ErrorCode::Unavailable,
                "rpc_fail",
            ))
        } else {
            Ok(proto_post("p1", 0, 0))
        }
    }
    async fn list_comments(
        &self,
        _post_id: &str,
        _parent_comment_id: Option<&str>,
        _cursor: Option<&str>,
        _limit: u32,
    ) -> chat_forum_docs::DomainResult<proto::ListForumCommentsResponse> {
        Ok(proto::ListForumCommentsResponse {
            comments: self.server_comments.clone(),
            next_cursor: String::new(),
        })
    }
    async fn create_comment(
        &self,
        _post_id: &str,
        _parent_comment_id: Option<&str>,
        _client_comment_id: &str,
        _body: &str,
    ) -> chat_forum_docs::DomainResult<proto::ForumComment> {
        Ok(proto::ForumComment::default())
    }
    async fn delete_comment(
        &self,
        _comment_id: &str,
        client_request_id: &str,
    ) -> chat_forum_docs::DomainResult<proto::ForumComment> {
        self.deleted_comment_ids
            .borrow_mut()
            .push(client_request_id.to_owned());
        if self.fail_mutations {
            Err(chat_forum_docs::DomainError::new(
                chat_forum_docs::ErrorCode::Unavailable,
                "rpc_fail",
            ))
        } else {
            Ok(proto::ForumComment::default())
        }
    }
    async fn set_vote(
        &self,
        _target_type: ForumTargetType,
        _target_id: &str,
        _value: ForumVoteValue,
    ) -> chat_forum_docs::DomainResult<proto::ForumVoteResult> {
        if self.fail_mutations {
            Err(chat_forum_docs::DomainError::new(
                chat_forum_docs::ErrorCode::Unavailable,
                "rpc_fail",
            ))
        } else {
            Ok(proto::ForumVoteResult::default())
        }
    }
}

fn controller_state_with_comment() -> ForumState {
    let mut s = state();
    s.can_moderate = true;
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 0, 0))], None, true);
    s.apply_comments_page("p1", None, vec![comment("c1", "cm1", "p1", None, 1)], None);
    s
}

#[test]
fn delete_requests_generate_valid_client_request_id() {
    let mut s = controller_state_with_comment();
    let post_req = s.begin_delete_post("p1").unwrap().unwrap();
    assert!(!post_req.client_request_id.is_empty());
    assert!(chat_forum_docs::is_uuid_v7(&post_req.client_request_id));

    let mut s = controller_state_with_comment();
    let comment_req = s.begin_delete_comment("p1", "cm1").unwrap().unwrap();
    assert!(!comment_req.client_request_id.is_empty());
    assert!(chat_forum_docs::is_uuid_v7(&comment_req.client_request_id));
    assert_ne!(
        comment_req.client_request_id,
        s.next_client_id(),
        "delete id must consume the client id sequence"
    );
}

#[tokio::test]
async fn controller_delete_post_sends_valid_id_and_rolls_back_on_failure() {
    let deleted = Rc::new(RefCell::new(Vec::new()));
    let rpc = MockForumRpc {
        deleted_post_ids: deleted.clone(),
        deleted_comment_ids: Rc::new(RefCell::new(Vec::new())),
        server_comments: Vec::new(),
        fail_mutations: true,
    };
    let mut controller =
        chat_forum_docs::ForumController::with_rpc(rpc, controller_state_with_comment());
    let err = controller.delete_post("p1").await.unwrap_err();
    assert_eq!(err.reason, "rpc_fail");
    let ids = deleted.borrow();
    assert_eq!(ids.len(), 1);
    assert!(!ids[0].is_empty());
    assert!(chat_forum_docs::is_uuid_v7(&ids[0]));
    // Optimistic tombstone rolled back and error recorded.
    assert!(!controller.state.post("p1").unwrap().is_deleted());
    assert_eq!(controller.state.post("p1").unwrap().title, "Post p1");
}

#[tokio::test]
async fn controller_delete_comment_sends_valid_id_and_rolls_back_on_failure() {
    let deleted = Rc::new(RefCell::new(Vec::new()));
    let rpc = MockForumRpc {
        deleted_post_ids: Rc::new(RefCell::new(Vec::new())),
        deleted_comment_ids: deleted.clone(),
        server_comments: Vec::new(),
        fail_mutations: true,
    };
    let mut controller =
        chat_forum_docs::ForumController::with_rpc(rpc, controller_state_with_comment());
    let err = controller.delete_comment("p1", "cm1").await.unwrap_err();
    assert_eq!(err.reason, "rpc_fail");
    let ids = deleted.borrow();
    assert_eq!(ids.len(), 1);
    assert!(chat_forum_docs::is_uuid_v7(&ids[0]));
    assert!(!controller.state.comment("p1", "cm1").unwrap().is_deleted());
    assert_eq!(
        controller.state.comment("p1", "cm1").unwrap().body_markdown,
        "comment cm1"
    );
    assert_eq!(controller.state.error.as_ref().unwrap().reason, "rpc_fail");
}

#[tokio::test]
async fn load_comments_preserves_pending_children_tombstones_and_votes() {
    let mut s = controller_state_with_comment();
    // Local loaded child under server root cm1.
    s.apply_comments_page(
        "p1",
        Some("cm1"),
        vec![comment("child", "ch1", "p1", Some("cm1"), 2)],
        None,
    );
    // Local optimistic vote on cm1.
    s.apply_vote(ForumTargetType::Comment, "p1", "cm1", ForumVoteValue::Up)
        .unwrap();
    // Local tombstone on a root comment cm2.
    s.apply_comments_page("p1", None, vec![comment("cm2", "c2", "p1", None, 1)], None);
    s.begin_delete_comment("p1", "c2").unwrap();
    // Pending optimistic comment.
    let pending_draft = ForumCommentDraft {
        client_comment_id: new_client_id(1_700_000_000_000, 50),
        post_id: "p1".into(),
        parent_id: None,
        body_markdown: "pending reply".into(),
    };
    s.begin_create_comment(pending_draft.clone()).unwrap();
    let pending_id = format!("pending:{}", pending_draft.client_comment_id);

    // Server refresh only returns cm1 and c2 (not child/pending), with stale vote.
    let rpc = MockForumRpc {
        deleted_post_ids: Rc::new(RefCell::new(Vec::new())),
        deleted_comment_ids: Rc::new(RefCell::new(Vec::new())),
        server_comments: vec![
            comment("c1", "cm1", "p1", None, 1).into(),
            comment("cm2", "c2", "p1", None, 1).into(),
        ],
        fail_mutations: false,
    };
    let mut controller = chat_forum_docs::ForumController::with_rpc(rpc, s);
    controller.load_comments("p1").await.unwrap();
    let thread = controller.state.thread("p1").unwrap();
    assert!(
        thread.by_id.contains_key(&pending_id),
        "pending comment lost"
    );
    assert!(thread.by_id.contains_key("ch1"), "loaded child lost");
    assert!(
        thread.by_id.get("c2").unwrap().is_deleted(),
        "local tombstone lost"
    );
    assert_eq!(
        thread.by_id.get("cm1").unwrap().my_vote,
        ForumVoteValue::Up,
        "optimistic vote lost"
    );
    assert!(
        thread
            .children_by_parent_id
            .get("cm1")
            .unwrap()
            .contains(&"ch1".to_owned())
    );
}

#[test]
fn loader_expands_replies_under_tombstoned_comments() {
    let mut fetched_parents = Vec::new();
    let thread = load_comment_thread("p1", &mut |request| {
        fetched_parents.push(request.parent_id.clone());
        match request.parent_id.as_deref() {
            None => {
                let mut dead = comment("dead", "dead", "p1", None, 1);
                dead.reply_count = 1;
                dead.deleted_at = Some(ts(1_700_000_000_000));
                Ok(CommentPage {
                    comments: vec![dead],
                    next_cursor: None,
                })
            }
            Some("dead") => Ok(CommentPage {
                comments: vec![comment("cm-child", "alive-child", "p1", Some("dead"), 2)],
                next_cursor: None,
            }),
            _ => Ok(CommentPage {
                comments: vec![],
                next_cursor: None,
            }),
        }
    })
    .unwrap();
    assert!(thread.by_id.contains_key("alive-child"));
    assert!(fetched_parents.contains(&Some("dead".to_owned())));
}

#[test]
fn comment_page_parent_mismatch_is_rejected_without_mutation() {
    let mut s = controller_state_with_comment();
    let before = s.thread("p1").unwrap().clone();
    let err = s
        .apply_comments_page_checked(
            "p1",
            None,
            vec![comment("orphan", "cm-o", "p1", Some("c1"), 2)],
            None,
        )
        .unwrap_err();
    assert_eq!(err.reason, "parent_mismatch");
    assert_eq!(s.thread("p1").unwrap(), &before);

    let mut builder = CommentTreeBuilder::new("p1");
    let _req = builder.next_request().unwrap();
    let page_err = builder
        .apply_page(CommentPage {
            comments: vec![comment("orphan", "cm-o", "p1", Some("c1"), 2)],
            next_cursor: None,
        })
        .unwrap_err();
    assert_eq!(page_err.reason, "parent_mismatch");
    assert!(builder.thread().is_empty());
}

#[tokio::test]
async fn controller_vote_failure_rolls_back_only_target_delta() {
    let rpc = MockForumRpc {
        deleted_post_ids: Rc::new(RefCell::new(Vec::new())),
        deleted_comment_ids: Rc::new(RefCell::new(Vec::new())),
        server_comments: Vec::new(),
        fail_mutations: true,
    };
    let mut controller =
        chat_forum_docs::ForumController::with_rpc(rpc, controller_state_with_comment());
    let err = controller
        .vote(ForumTargetType::Post, "p1", "p1", ForumVoteValue::Up)
        .await
        .unwrap_err();
    assert_eq!(err.reason, "rpc_fail");
    assert_eq!(controller.state.post("p1").unwrap().score, 0);
    assert_eq!(
        controller.state.my_vote(ForumTargetType::Post, "p1"),
        ForumVoteValue::None
    );
    assert_eq!(controller.state.error.as_ref().unwrap().reason, "rpc_fail");
    // Unrelated comment state intact.
    assert_eq!(
        controller.state.comment("p1", "cm1").unwrap().body_markdown,
        "comment cm1"
    );
}

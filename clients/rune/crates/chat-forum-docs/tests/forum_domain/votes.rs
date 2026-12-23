use super::*;

#[test]
fn votes_toggle_ack_rollback_and_reactions() {
    let mut s = state();
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 0, 0))], None, true);
    s.apply_comments_page("p1", None, vec![comment("c1", "cm1", "p1", None, 1)], None);

    // Post vote: up, repeat no-op, switch to down.
    let effect = s
        .dispatch(ForumAction::Vote {
            target_type: ForumTargetType::Post,
            post_id: "p1".into(),
            target_id: "p1".into(),
            value: ForumVoteValue::Up,
        })
        .unwrap();
    assert!(matches!(
        effect,
        ForumEffect::SetVote(proto::SetForumVoteRequest { value, .. }) if value == 1
    ));
    assert_eq!(s.post("p1").unwrap().score, 1);
    assert_eq!(s.post("p1").unwrap().upvotes, 1);
    assert_eq!(s.my_vote(ForumTargetType::Post, "p1"), ForumVoteValue::Up);
    assert!(
        s.dispatch(ForumAction::Vote {
            target_type: ForumTargetType::Post,
            post_id: "p1".into(),
            target_id: "p1".into(),
            value: ForumVoteValue::Up,
        })
        .is_none()
    );
    assert_eq!(s.post("p1").unwrap().score, 1);
    assert!(
        s.apply_vote(ForumTargetType::Post, "p1", "p1", ForumVoteValue::Down)
            .unwrap()
    );
    assert_eq!(s.post("p1").unwrap().score, -1);
    assert_eq!(s.post("p1").unwrap().upvotes, 0);
    assert_eq!(s.post("p1").unwrap().downvotes, 1);

    // Authoritative ack replaces counters with absolute server values.
    assert!(s.ack_vote(
        ForumTargetType::Post,
        "p1",
        "p1",
        proto::ForumVoteResult {
            score: 10,
            upvotes: 12,
            downvotes: 2,
            my_vote: 1,
        }
    ));
    assert_eq!(s.post("p1").unwrap().score, 10);
    assert_eq!(s.post("p1").unwrap().upvotes, 12);
    assert_eq!(s.my_vote(ForumTargetType::Post, "p1"), ForumVoteValue::Up);

    // Rollback restores previous counters/value.
    let before = s.post("p1").unwrap().clone();
    assert!(
        s.apply_vote(ForumTargetType::Post, "p1", "p1", ForumVoteValue::Down)
            .unwrap()
    );
    assert_eq!(s.post("p1").unwrap().score, 8);
    assert!(s.rollback_vote(
        ForumTargetType::Post,
        "p1",
        "p1",
        Some(chat_forum_docs::DomainError::new(
            chat_forum_docs::ErrorCode::Unavailable,
            "rpc_timeout"
        ))
    ));
    assert_eq!(s.post("p1").unwrap().score, before.score);
    assert_eq!(s.post("p1").unwrap().upvotes, before.upvotes);
    assert_eq!(s.my_vote(ForumTargetType::Post, "p1"), ForumVoteValue::Up);
    assert_eq!(s.error.as_ref().unwrap().reason, "rpc_timeout");

    // Comment votes.
    assert!(
        s.apply_vote(ForumTargetType::Comment, "p1", "cm1", ForumVoteValue::Up)
            .unwrap()
    );
    assert_eq!(s.comment("p1", "cm1").unwrap().score, 1);
    assert!(s.ack_vote(
        ForumTargetType::Comment,
        "p1",
        "cm1",
        proto::ForumVoteResult {
            score: 5,
            upvotes: 6,
            downvotes: 1,
            my_vote: 2,
        }
    ));
    assert_eq!(s.comment("p1", "cm1").unwrap().score, 5);
    assert_eq!(
        s.my_vote(ForumTargetType::Comment, "cm1"),
        ForumVoteValue::Down
    );

    // Deleted targets reject votes.
    s.apply_comments_page("p1", Some("cm1"), vec![], None);
    s.can_moderate = true;
    s.begin_delete_comment("p1", "cm1").unwrap();
    let err = s
        .apply_vote(ForumTargetType::Comment, "p1", "cm1", ForumVoteValue::Up)
        .unwrap_err();
    assert_eq!(err.reason, "comment_deleted");

    // Reactions have no proto RPC/event: actions report unavailable and do not
    // mutate client-local chips.
    assert_eq!(s.post("p1").unwrap().reactions.len(), 0);
    assert!(
        s.dispatch(ForumAction::ToggleReaction {
            target_type: ForumTargetType::Post,
            post_id: "p1".into(),
            target_id: "p1".into(),
            emoji: "🔥".into(),
        })
        .is_none()
    );
    assert!(s.post("p1").unwrap().reactions.is_empty());
    assert_eq!(
        s.toggle_reaction(ForumTargetType::Post, "p1", "p1", "🔥")
            .unwrap_err()
            .reason,
        "reactions_unavailable"
    );
    assert!(s.post("p1").unwrap().reactions.is_empty());
}

#[test]
fn comment_delete_keeps_tree_and_decrements_counts() {
    let mut s = state();
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 0, 0))], None, true);
    s.apply_comments_page(
        "p1",
        None,
        vec![{
            let mut c = comment("c1", "r1", "p1", None, 1);
            c.reply_count = 1;
            c
        }],
        None,
    );
    s.apply_comments_page(
        "p1",
        Some("r1"),
        vec![comment("c2", "c1", "p1", Some("r1"), 2)],
        None,
    );
    s.posts[0].comment_count = 2;

    // Non-author cannot delete; author can.
    let err = s.begin_delete_comment("p1", "c1").unwrap_err();
    assert_eq!(err.reason, "not_allowed");
    s.viewer_id = "u-other".into();
    let req = s.begin_delete_comment("p1", "c1").unwrap().unwrap();
    assert_eq!(req.comment_id, "c1");
    assert!(s.comment("p1", "c1").unwrap().is_deleted());
    assert_eq!(s.comment("p1", "r1").unwrap().reply_count, 0);
    assert_eq!(s.post("p1").unwrap().comment_count, 1);
    // Child preserved under tombstoned parent.
    assert!(s.comment("p1", "r1").is_some());
    // Idempotent delete.
    assert!(s.begin_delete_comment("p1", "c1").unwrap().is_none());
}

#[test]
fn dispatch_submit_actions_queue_effects() {
    let mut s = state();
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 0, 0))], None, true);
    // UI text input via dispatch + submit effect.
    s.dispatch(ForumAction::NewPostTitle("  A title ".into()));
    s.dispatch(ForumAction::NewPostBody("Body".into()));
    s.dispatch(ForumAction::ToggleNewPostTag("bug".into()));
    let effect = s.dispatch(ForumAction::SubmitNewPost).unwrap();
    assert!(
        matches!(effect, ForumEffect::CreatePost(ref req) if req.title == "A title" && req.tags == vec!["bug"])
    );
    assert!(s.take_pending_effect().is_some());
    assert!(s.take_pending_effect().is_none());

    // Reply draft + submit.
    s.dispatch(ForumAction::ToggleReplyTarget("p1".into()));
    s.dispatch(ForumAction::ReplyDraft {
        target_id: "p1".into(),
        body: "hello".into(),
    });
    let effect = s
        .dispatch(ForumAction::SubmitReply {
            post_id: "p1".into(),
            parent_id: None,
            target_id: "p1".into(),
        })
        .unwrap();
    assert!(
        matches!(effect, ForumEffect::CreateComment(ref req) if req.body == "hello" && req.parent_comment_id.is_empty())
    );

    // Load more without cursor is no-op; LoadComments returns cursor=100 effect.
    assert!(s.dispatch(ForumAction::LoadMore).is_none());
    let effect = s
        .dispatch(ForumAction::LoadComments {
            post_id: "p1".into(),
            parent_id: None,
        })
        .unwrap();
    assert!(matches!(
        effect,
        ForumEffect::LoadComments { limit: 100, .. }
    ));

    // Show post selection.
    s.dispatch(ForumAction::SelectPost(Some("p1".into())));
    assert_eq!(s.selected_post_id.as_deref(), Some("p1"));
    s.dispatch(ForumAction::SelectPost(None));
    assert!(s.selected_post_id.is_none());
}

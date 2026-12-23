use super::*;

#[test]
fn feed_pages_sort_and_pending_preserved() {
    let mut s = state();
    let added = s.apply_posts_page(
        vec![
            ForumPost::from(proto_post("p1", 5, 1)),
            ForumPost::from(proto_post("p2", 3, 0)),
        ],
        Some("cursor-2".into()),
        true,
    );
    assert_eq!(added, 2);
    assert_eq!(s.posts.len(), 2);
    assert_eq!(s.my_vote(ForumTargetType::Post, "p1"), ForumVoteValue::Up);
    assert_eq!(s.my_vote(ForumTargetType::Post, "p2"), ForumVoteValue::None);
    assert_eq!(s.next_cursor.as_deref(), Some("cursor-2"));

    // Begin creating a post (optimistic pending sits at top).
    let draft = ForumPostDraft {
        client_post_id: new_client_id(1_700_000_000_000, 1),
        title: "  New post  ".into(),
        body_markdown: "hello".into(),
        tags: vec!["bug".into()],
    };
    let request = s.begin_create_post(draft).unwrap().unwrap();
    assert_eq!(request.title, "New post");
    assert_eq!(s.posts[0].title, "New post");
    assert!(s.posts[0].is_pending());
    // Same client_post_id is idempotent while pending.
    let duplicate = ForumPostDraft {
        client_post_id: new_client_id(1_700_000_000_000, 1),
        title: "different".into(),
        body_markdown: "".into(),
        tags: vec![],
    };
    assert!(s.begin_create_post(duplicate).unwrap().is_none());

    // Refresh feed replaces remote posts, preserves pending post and comments.
    s.apply_posts_page(vec![ForumPost::from(proto_post("p1", 9, 2))], None, true);
    assert_eq!(s.posts.len(), 2);
    assert!(s.posts.iter().any(|p| p.id == "p1" && p.score == 9));
    assert!(s.posts.iter().any(|p| p.is_pending()));
    assert!(s.next_cursor.is_none());

    // Sort is a feed reload effect; same sort still returns an effect.
    s.set_sort(ForumPostSort::New);
    let effect = s
        .dispatch(ForumAction::SetSort(ForumPostSort::New))
        .unwrap();
    assert!(
        matches!(effect, ForumEffect::ListPosts { sort, .. } if sort == ForumPostSort::Top || sort == ForumPostSort::New)
    );
    assert_eq!(s.sort, ForumPostSort::New);
}

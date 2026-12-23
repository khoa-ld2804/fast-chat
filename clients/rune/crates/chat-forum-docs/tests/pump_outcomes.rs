//! Integration-layer safety: async forum/document pumps return outcomes and
//! apply them to the live state, so edits/actions made while an RPC is in
//! flight survive success and failure paths.

use chat_forum_docs::documents::controller::{
    DocumentRemoteOutcome, apply_remote_outcome as apply_doc_outcome,
};
use chat_forum_docs::documents::{
    DocumentAction, DocumentEffect, DocumentMode, DocumentRecord, DocumentState,
};
use chat_forum_docs::forum::controller::{
    ForumRemoteOutcome, apply_remote_error as apply_forum_error,
    apply_remote_outcome as apply_forum_outcome,
};
use chat_forum_docs::forum::state::{ForumInitOptions, ForumState};
use chat_forum_docs::{DomainError, ForumAction, ForumEffect, ForumPost, ForumPostSort, proto};
use prost_types::Timestamp;

fn ts(ms: i64) -> Timestamp {
    Timestamp {
        seconds: ms / 1000,
        nanos: ((ms % 1000) * 1_000_000) as i32,
    }
}

fn proto_post(id: &str, score: i64) -> proto::ForumPost {
    proto::ForumPost {
        id: id.into(),
        room_id: "forum-1".into(),
        room_seq: 1,
        author_id: "u-other".into(),
        client_post_id: "00000000-0000-7000-8000-000000000001".into(),
        title: format!("Post {id}"),
        body: "Body".into(),
        score,
        upvotes: score.max(0) as u32,
        downvotes: 0,
        my_vote: 0,
        comment_count: 0,
        pinned: false,
        tags: vec![],
        created_at: Some(ts(1_700_000_000_000)),
        edited_at: None,
        deleted_at: None,
    }
}

fn forum_state() -> ForumState {
    ForumState::with_options(
        "forum-1",
        ForumInitOptions {
            viewer_id: "u-alex".into(),
            viewer_name: "Alex".into(),
            can_moderate: true,
            sort: ForumPostSort::Top,
            now_ms: 1_700_000_000_000,
        },
    )
}

#[test]
fn forum_submit_in_flight_preserves_newer_draft_and_selection() {
    let mut state = forum_state();
    state.apply_posts_page(vec![ForumPost::from(proto_post("p1", 1))], None, true);
    state.dispatch(ForumAction::NewPostTitle("Submit me".into()));
    state.dispatch(ForumAction::NewPostBody("body".into()));
    let effect = state
        .dispatch(ForumAction::SubmitNewPost)
        .expect("submit emits CreatePost");
    let ForumEffect::CreatePost(request) = &effect else {
        panic!("expected CreatePost");
    };
    let client_post_id = request.client_post_id.clone();

    // UI keeps working while the CreatePost RPC is in flight.
    state.dispatch(ForumAction::NewPostTitle(
        "next draft typed while waiting".into(),
    ));
    state.dispatch(ForumAction::SelectPost(Some("p1".into())));
    state.reply_drafts.insert(
        "p1".into(),
        rune::TextEdit::new("reply draft typed while waiting"),
    );

    let mut server = proto_post("server-post-1", 0);
    server.client_post_id = client_post_id.clone();
    server.title = "Submit me".into();
    apply_forum_outcome(
        &mut state,
        &effect,
        ForumRemoteOutcome::PostCreated {
            client_post_id,
            post: server,
        },
    )
    .expect("apply create ack");

    assert_eq!(state.posts[0].id, "server-post-1");
    assert!(state.pending_posts.is_empty());
    assert_eq!(
        state.new_post_title.text, "next draft typed while waiting",
        "draft typed while RPC was in flight must not be overwritten"
    );
    assert_eq!(state.selected_post_id.as_deref(), Some("p1"));
    assert_eq!(
        state
            .reply_drafts
            .get("p1")
            .map(|draft| draft.text.as_str()),
        Some("reply draft typed while waiting")
    );
}

#[test]
fn forum_load_posts_in_flight_keeps_local_draft_and_pending_write() {
    let mut state = forum_state();
    state.loading = true;
    let effect = ForumEffect::ListPosts {
        room_id: "forum-1".into(),
        sort: ForumPostSort::Top,
        cursor: None,
        limit: 50,
    };
    state.dispatch(ForumAction::NewPostTitle("draft survives reload".into()));
    state.dispatch(ForumAction::NewPostBody("body draft".into()));
    let response = proto::ListForumPostsResponse {
        posts: vec![proto_post("server-1", 5)],
        next_cursor: "cursor-2".into(),
    };
    apply_forum_outcome(
        &mut state,
        &effect,
        ForumRemoteOutcome::PostsPage {
            replace: true,
            response,
        },
    )
    .expect("apply page");
    assert_eq!(state.posts.len(), 1);
    assert_eq!(state.new_post_title.text, "draft survives reload");
    assert_eq!(state.new_post_body.text, "body draft");
}

#[test]
fn forum_delete_failure_restores_only_post_and_keeps_concurrent_draft() {
    let mut state = forum_state();
    state.apply_posts_page(vec![ForumPost::from(proto_post("p1", 1))], None, true);
    let effect = state
        .dispatch(ForumAction::DeletePost("p1".into()))
        .expect("delete emits effect");
    assert!(state.post("p1").is_some_and(|post| post.is_deleted()));
    state.dispatch(ForumAction::NewPostTitle("typed during delete".into()));

    apply_forum_error(
        &mut state,
        &effect,
        DomainError::permission_denied("not_allowed"),
    );
    let post = state.post("p1").expect("post restored");
    assert!(!post.is_deleted());
    assert_eq!(post.title, "Post p1");
    assert_eq!(state.new_post_title.text, "typed during delete");
    assert_eq!(
        state.error.as_ref().map(|err| err.reason.as_str()),
        Some("not_allowed")
    );
}

fn document_record(title: &str, body: &str, rev: i64) -> DocumentRecord {
    DocumentRecord {
        room_id: "doc-1".into(),
        title: title.into(),
        body_markdown: body.into(),
        revision: rev,
        updated_by: "u-alex".into(),
        updated_at: Some(ts(1_700_000_000_000)),
        created_at: Some(ts(1_699_000_000_000)),
    }
}

#[test]
fn document_save_in_flight_preserves_newer_local_draft() {
    let mut state = DocumentState::new("doc-1");
    assert!(state.apply_loaded(document_record("Plan", "v1", 1)));
    assert_eq!(state.mode, DocumentMode::Read);
    state.set_mode(DocumentMode::Edit);
    state.edit_title("Plan v2");
    state.edit_body("body v1");
    let effect = state.dispatch(DocumentAction::Save).expect("save effect");
    assert!(matches!(effect, DocumentEffect::UpdateDocument { .. }));
    let generation = state.pending_save_generation.expect("generation armed");

    // User continues typing while UpdateDocument is in flight.
    state.edit_body("body v2 typed while save in flight");
    apply_doc_outcome(
        &mut state,
        &effect,
        generation,
        Ok(DocumentRemoteOutcome::Saved(document_record(
            "Plan v2", "body v1", 2,
        ))),
    )
    .expect("apply save result");

    assert_eq!(state.revision, 2);
    assert_eq!(state.body_markdown, "body v1");
    assert_eq!(
        state.draft_body_markdown,
        "body v2 typed while save in flight"
    );
    assert!(state.dirty, "newer draft stays dirty");
    assert!(!state.saving);
}

#[test]
fn document_save_failure_and_stale_generation_do_not_clobber_state() {
    let mut state = DocumentState::new("doc-1");
    assert!(state.apply_loaded(document_record("Plan", "v1", 1)));
    state.set_mode(DocumentMode::Edit);
    state.edit_title("Plan v2");
    state.edit_body("v1");
    let effect = state.dispatch(DocumentAction::Save).expect("save effect");
    let generation = state.pending_save_generation.expect("generation");
    state.edit_body("newer edit");
    let error = DomainError::failed_precondition("version_conflict");
    assert!(apply_doc_outcome(&mut state, &effect, generation, Err(error)).is_err());
    assert_eq!(state.draft_body_markdown, "newer edit");
    assert!(state.error.is_some());
    assert!(!state.saving);

    // Simulate a delayed second save whose generation was superseded: the
    // stale response must not overwrite current status/draft.
    let stale_effect = DocumentEffect::UpdateDocument {
        room_id: "doc-1".into(),
        base_revision: 1,
        title: "old".into(),
        body_markdown: "old".into(),
    };
    assert!(
        apply_doc_outcome(
            &mut state,
            &stale_effect,
            generation + 99,
            Ok(DocumentRemoteOutcome::Saved(document_record(
                "old", "old", 99
            )))
        )
        .is_ok()
    );
    assert_eq!(state.revision, 1, "stale generation ignored");
    assert_eq!(state.draft_title, "Plan v2");
    assert_eq!(state.draft_body_markdown, "newer edit");
}

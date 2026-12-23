//! Forum domain tests: feed/show, idempotent create/delete, replies + depth,
//! comment tree pagination/connectors, voting/rollback, reactions, UI smoke.

use std::cell::RefCell;
use std::rc::Rc;

use chat_forum_docs::forum::{
    CommentPage, CommentPageRequest, CommentTreeBuilder, ForumAction, ForumCommentDraft,
    ForumCommentLoader, ForumCommentThread, ForumEffect, ForumInitOptions, ForumPost,
    ForumPostDraft, ForumState, ForumTargetType, ForumVoteValue, load_comment_thread,
    thread_connectors,
};
use chat_forum_docs::proto;
use chat_forum_docs::{ForumComment, ForumPostSort, new_client_id};
use prost_types::Timestamp;

fn ts(ms: i64) -> Timestamp {
    Timestamp {
        seconds: ms / 1000,
        nanos: ((ms % 1000) * 1_000_000) as i32,
    }
}

fn state() -> ForumState {
    ForumState::with_options(
        "forum-1",
        ForumInitOptions {
            viewer_id: "u-alex".into(),
            viewer_name: "Alex".into(),
            can_moderate: false,
            sort: ForumPostSort::Top,
            now_ms: 1_700_000_000_000,
        },
    )
}

fn proto_post(id: &str, score: i64, my_vote: i32) -> proto::ForumPost {
    proto::ForumPost {
        id: id.into(),
        room_id: "forum-1".into(),
        room_seq: 1,
        author_id: "u-other".into(),
        client_post_id: new_client_id(1_700_000_000_000, score as u64 + 7),
        title: format!("Post {id}"),
        body: "Body **markdown**".into(),
        score,
        upvotes: score.max(0) as u32,
        downvotes: 0,
        my_vote,
        comment_count: 0,
        pinned: false,
        tags: vec!["question".into()],
        created_at: Some(ts(1_700_000_000_000)),
        edited_at: None,
        deleted_at: None,
    }
}

fn comment(
    client_id: &str,
    id: &str,
    post_id: &str,
    parent: Option<&str>,
    depth: u32,
) -> ForumComment {
    ForumComment {
        id: id.into(),
        room_id: "forum-1".into(),
        post_id: post_id.into(),
        room_seq: 0,
        author_id: "u-other".into(),
        client_comment_id: client_id.into(),
        parent_id: parent.map(str::to_owned),
        depth,
        body_markdown: format!("comment {id}"),
        score: 0,
        upvotes: 0,
        downvotes: 0,
        my_vote: ForumVoteValue::None,
        reply_count: 0,
        reactions: Vec::new(),
        created_at: Some(ts(1_700_000_000_000)),
        edited_at: None,
        deleted_at: None,
    }
}

#[path = "forum_domain/comments.rs"]
mod comments;
#[path = "forum_domain/controller.rs"]
mod controller;
#[path = "forum_domain/feed.rs"]
mod feed;
#[path = "forum_domain/i18n.rs"]
mod i18n;
#[path = "forum_domain/posts.rs"]
mod posts;
#[path = "forum_domain/views.rs"]
mod views;
#[path = "forum_domain/votes.rs"]
mod votes;

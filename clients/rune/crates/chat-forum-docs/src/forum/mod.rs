//! Forum domain: types, validation, optimistic state, RPC, loaders, Rune view.

pub mod controller;
pub mod loader;
pub mod rpc;
pub mod state;
pub mod types;
pub mod view;

pub use controller::ForumController;
pub use loader::{
    CommentPage, CommentPageRequest, CommentTreeBuilder, ForumCommentLoader, ThreadConnector,
    load_comment_thread, thread_connectors,
};
pub use rpc::{
    ForumRpc, apply_vote_result_to_comment, apply_vote_result_to_post,
    build_create_comment_request, build_create_post_request, build_list_comments_request,
    build_list_posts_request,
};
pub use state::{ForumAction, ForumEffect, ForumInitOptions, ForumState, new_client_id};
pub use types::*;
pub use view::{ForumHost, forum_error_message, view};

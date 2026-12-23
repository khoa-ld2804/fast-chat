//! Fast Chat native Forum + Documents domain.
//!
//! - [`error`] / [`validation`]: gRPC-aligned domain errors and shared text
//!   limits from `docs/10-limits-and-errors.md`.
//! - [`markdown`]: safe DOM-free Markdown subset parser + Rune renderer
//!   (`https`/`http` only, blocked links stay literal, raw HTML text).
//! - [`editor`]: selection-aware textarea formatting actions + shortcuts.
//! - [`forum`]: `ForumService` types, validation, optimistic state, comment
//!   tree loader, connector layout metadata, RPC client, Rune view.
//! - [`documents`]: `DocumentService` types, validation, draft/save/conflict
//!   state machine, optional debounce autosave, RPC client, document-room tree
//!   and sidebar ordering, controller, Rune editor/preview view.
//! - [`workspace`]: combined tabbed `ForumDocsState` + `view`.
//!
//! Proto gaps (no server RPCs, kept client-local or omitted): forum reactions,
//! pin/best-answer/edit, post/comment edit; document versions/history/restore,
//! sharing/permissions management, binary attachments, room rename/move/delete.
//! Document rooms are created/listed through `RoomService`
//! (`CreateRoom kind=DOCUMENT`, `ListRooms` filtered) — see
//! [`documents::DocumentRoomRpc`].

pub mod editor;
pub mod error;
pub mod i18n;
pub mod links;
pub mod markdown;
pub mod validation;

pub mod documents;
pub mod forum;
pub mod workspace;

pub use documents::{
    AutosavePolicy, DocumentAction, DocumentController, DocumentEffect, DocumentHost,
    DocumentInitOptions, DocumentMode, DocumentNodeKind, DocumentPendingSave, DocumentRoomRpc,
    DocumentRpc, DocumentSaveStatus, DocumentState, DocumentTree, DocumentTreeNode, DocumentView,
    DocumentWorkspace, SidebarRow, build_create_document_room_request, build_get_document_request,
    build_list_rooms_request, build_update_document_request, document_error_text,
    document_status_message, select_document_view, view as view_documents,
};
pub use editor::{
    MarkdownFormatAction, MarkdownFormatResult, apply_markdown_format, format_shortcut_for,
};
pub use error::{DomainError, DomainResult, ErrorCode};
pub use forum::{
    CommentPage, CommentPageRequest, CommentTreeBuilder, ForumAction, ForumComment,
    ForumCommentDraft, ForumCommentLoader, ForumCommentThread, ForumController, ForumEffect,
    ForumHost, ForumInitOptions, ForumPendingVote, ForumPendingWrite, ForumPost, ForumPostDraft,
    ForumPostSort, ForumReaction, ForumRpc, ForumState, ForumTargetType, ForumVoteValue,
    ThreadConnector, build_create_comment_request, build_create_post_request,
    build_list_comments_request, build_list_posts_request, clamp_comment_limit, clamp_post_limit,
    forum_error_message, forum_vote_key, load_comment_thread, new_client_id, thread_connectors,
    validate_comment_body, validate_depth, validate_post_body, validate_post_title, validate_tags,
    view as view_forum,
};
pub use i18n::{LanguageId, language, set_language, t as t_current, tr as tr_current};
pub use links::PendingLink;
pub use markdown::{
    Block, Inline, LinkClassification, LinkSafety, MAX_BLOCK_DEPTH, MarkdownDensity,
    MarkdownDocument, classify_link, escape_markdown, inline_plain_text, parse_markdown,
    plain_text, render_markdown, render_markdown_with_links,
};
pub use validation::{
    code_point_len, has_invalid_control, is_uuid_v7, utf8_byte_len, validate_client_request_id,
};
pub use workspace::{ForumDocsState, ForumDocsTab, ForumDocsTabHost, view, view_host};

/// SSOT proto alias used by the domain.
pub use chat_proto::v1 as proto;

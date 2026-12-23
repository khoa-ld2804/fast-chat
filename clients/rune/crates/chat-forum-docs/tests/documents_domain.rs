//! Documents domain tests: load/save, in-flight draft preservation, revision
//! conflicts + reload, autosave policy, read-only guards, external snapshots,
//! validation, tree + view smoke.

use chat_forum_docs::documents::{
    AutosavePolicy, DocumentAction, DocumentEffect, DocumentInitOptions, DocumentMode,
    DocumentNodeKind, DocumentRecord, DocumentSaveStatus, DocumentState, DocumentTree,
    DocumentWorkspace, SidebarRow, document_error_text, document_status_message,
    select_document_view, validate_base_revision, validate_document_body, validate_document_title,
    validate_document_update,
};
use chat_forum_docs::editor::{MarkdownFormatAction, apply_markdown_format, format_shortcut_for};
use chat_forum_docs::markdown::{
    Block, Inline, LinkClassification, LinkSafety, MarkdownDensity, classify_link, escape_markdown,
    parse_markdown, render_markdown,
};
use chat_forum_docs::{DomainError, ErrorCode};
use prost_types::Timestamp;

fn ts(secs: i64) -> Timestamp {
    Timestamp {
        seconds: secs,
        nanos: 0,
    }
}

fn record(room: &str, title: &str, body: &str, rev: i64) -> DocumentRecord {
    DocumentRecord {
        room_id: room.into(),
        title: title.into(),
        body_markdown: body.into(),
        revision: rev,
        updated_by: "u-alex".into(),
        updated_at: Some(ts(1_700_000_000)),
        created_at: Some(ts(1_699_000_000)),
    }
}

fn loaded(rev: i64) -> DocumentState {
    let mut s = DocumentState::new("doc-1");
    s.apply_loaded(record("doc-1", "Plan", "# Heading\n\nBody", rev));
    s
}

#[path = "documents_domain/autosave.rs"]
mod autosave;
#[path = "documents_domain/bindings.rs"]
mod bindings;
#[path = "documents_domain/guards.rs"]
mod guards;
#[path = "documents_domain/reload.rs"]
mod reload;
#[path = "documents_domain/save.rs"]
mod save;
#[path = "documents_domain/tree.rs"]
mod tree;
#[path = "documents_domain/views.rs"]
mod views;

//! Derived document view model (parity with `core/documents/selectors.ts`).

use crate::documents::state::{DocumentMode, DocumentSaveStatus, DocumentState};
use crate::documents::types::*;
use crate::i18n::{t, tr};
use crate::validation::code_point_len;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentView {
    pub display_title: String,
    pub draft_display_title: String,
    pub is_empty: bool,
    pub dirty: bool,
    pub can_edit: bool,
    pub can_save: bool,
    pub title_length: usize,
    pub title_limit: usize,
    pub body_bytes: usize,
    pub body_limit: usize,
    pub title_error: Option<String>,
    pub body_error: Option<String>,
    pub conflict: bool,
    pub pending: bool,
    pub saved: bool,
    pub updated_label: String,
    pub status_message: String,
    pub mode: DocumentMode,
    pub status: DocumentSaveStatus,
    pub revision: i64,
    pub loading: bool,
}

/// Uses the live text edits as effective drafts (Rune binds the textarea to
/// `title_edit`/`body_edit`).
pub fn select_document_view(state: &DocumentState) -> DocumentView {
    let draft_title = &state.title_edit.text;
    let draft_body = &state.body_edit.text;
    let title_error = validate_document_title(draft_title).err();
    let body_error = validate_document_body(draft_body).err();
    let dirty = draft_title != &state.title || draft_body != &state.body_markdown;
    let conflict = state.status == DocumentSaveStatus::Conflict;
    let title_error_message = title_error
        .as_ref()
        .map(|error| match error.reason.as_str() {
            "document_title_too_long" => t("documents.error.titleTooLong"),
            _ => t("documents.error.titleInvalid"),
        });
    let body_error_message = body_error
        .as_ref()
        .map(|error| match error.reason.as_str() {
            "document_body_too_long" => t("documents.error.bodyTooLong"),
            _ => t("documents.error.bodyInvalid"),
        });
    let display_title = display_document_title(&state.title);
    let draft_display_title = display_document_title(draft_title);
    let updated_label = state.updated_at_label.clone().unwrap_or_else(|| {
        if state.updated_at.is_some() {
            let revision = state.revision.to_string();
            tr("documents.revision", &[("revision", &revision)])
        } else {
            String::new()
        }
    });
    DocumentView {
        display_title,
        draft_display_title,
        is_empty: state.body_markdown.is_empty() && draft_body.is_empty(),
        dirty,
        can_edit: state.can_edit,
        can_save: state.can_edit
            && state.mode == DocumentMode::Edit
            && !state.saving
            && !conflict
            && dirty
            && title_error.is_none()
            && body_error.is_none(),
        title_length: code_point_len(draft_title),
        title_limit: DOCUMENT_TITLE_CODE_POINTS_LIMIT,
        body_bytes: draft_body.len(),
        body_limit: DOCUMENT_BODY_BYTES_LIMIT,
        title_error: title_error_message,
        body_error: body_error_message,
        conflict,
        pending: state.saving || state.status == DocumentSaveStatus::Pending,
        saved: state.status == DocumentSaveStatus::Saved,
        updated_label,
        status_message: document_status_message(state),
        mode: state.mode,
        status: state.status,
        revision: state.revision,
        loading: state.loading,
    }
}

/// Human status line mirroring the web selector messages.
pub fn document_status_message(state: &DocumentState) -> String {
    if state.mode == DocumentMode::Read {
        return String::new();
    }
    if state.status == DocumentSaveStatus::Conflict {
        return match state.error.as_ref().and_then(|e| e.current_revision) {
            Some(revision) => {
                let revision = revision.to_string();
                tr("documents.conflictRevision", &[("revision", &revision)])
            }
            None => t("documents.conflictNoRevision"),
        };
    }
    if state.error.is_some() {
        return document_error_text(state);
    }
    if state.status == DocumentSaveStatus::Pending {
        return t("documents.statusSaving");
    }
    if state.status == DocumentSaveStatus::Saved {
        return t("documents.statusSaved");
    }
    let dirty = state.title_edit.text != state.title || state.body_edit.text != state.body_markdown;
    if dirty {
        return t("documents.statusUnsaved");
    }
    String::new()
}

pub fn document_error_text(state: &DocumentState) -> String {
    let Some(error) = &state.error else {
        return String::new();
    };
    match error.reason.as_str() {
        "conflict" => match error.current_revision {
            Some(revision) => {
                let revision = revision.to_string();
                tr("documents.conflictRevision", &[("revision", &revision)])
            }
            None => t("documents.conflictNoRevision"),
        },
        "document_title_too_long" => t("documents.error.titleTooLong"),
        "document_title_invalid" => t("documents.error.titleInvalid"),
        "document_body_too_long" => t("documents.error.bodyTooLong"),
        "document_body_invalid" => t("documents.error.bodyInvalid"),
        "invalid_revision" => t("documents.error.invalidRevision"),
        "not_allowed" | "permission_denied" => t("documents.error.readOnly"),
        "room_not_found" | "post_not_found" => t("documents.error.notFound"),
        _ => t("documents.error.generic"),
    }
}

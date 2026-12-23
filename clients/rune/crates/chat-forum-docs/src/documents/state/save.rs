//! Document save lifecycle, autosave policy application and conflict recovery.

use crate::documents::types::*;
use crate::error::{DomainError, DomainResult};

use super::types::{DocumentMode, DocumentPendingSave, DocumentSaveStatus, DocumentState};

impl DocumentState {
    /// Begins an explicit save. Returns the UpdateDocument RPC request or the
    /// validation/permission error (stored on the state for UI display).
    pub fn begin_save(
        &mut self,
        base_revision: Option<i64>,
    ) -> DomainResult<chat_proto::v1::UpdateDocumentRequest> {
        self.sync_drafts_from_edits();
        if !self.can_edit {
            let error = DomainError::permission_denied("not_allowed");
            self.set_error(error.clone(), DocumentSaveStatus::Error);
            return Err(error);
        }
        if self.saving {
            return Err(DomainError::failed_precondition("save_in_progress"));
        }
        if self.mode != DocumentMode::Edit {
            return Err(DomainError::failed_precondition("not_editing"));
        }
        let base = base_revision.unwrap_or(self.revision);
        if base < 1 {
            let error = DomainError::invalid("invalid_revision").with_field("base_revision");
            self.set_error(error.clone(), DocumentSaveStatus::Error);
            return Err(error);
        }
        if let Err(error) = validate_document_title(&self.draft_title) {
            self.set_error(error.clone(), Self::error_status(&error));
            return Err(error);
        }
        if let Err(error) = validate_document_body(&self.draft_body_markdown) {
            self.set_error(error.clone(), Self::error_status(&error));
            return Err(error);
        }
        let pending = DocumentPendingSave {
            base_revision: base,
            title: self.draft_title.clone(),
            body_markdown: self.draft_body_markdown.clone(),
        };
        let request = chat_proto::v1::UpdateDocumentRequest {
            room_id: self.room_id.clone(),
            base_revision: base,
            title: pending.title.clone(),
            body_markdown: pending.body_markdown.clone(),
        };
        self.pending = Some(pending);
        self.save_generation = self.save_generation.wrapping_add(1);
        self.pending_save_generation = Some(self.save_generation);
        self.saving = true;
        self.status = DocumentSaveStatus::Pending;
        self.error = None;
        self.autosave_dirty_since_ms = None;
        self.confirm_cancel = false;
        self.confirm_reload = false;
        Ok(request)
    }

    /// Applies an authoritative UpdateDocument response. Newer edits typed
    /// while the save was in flight survive and stay dirty.
    pub fn apply_saved(&mut self, document: DocumentRecord) {
        self.sync_drafts_from_edits();
        let submitted = self.pending.clone().unwrap_or(DocumentPendingSave {
            base_revision: self.revision,
            title: self.draft_title.clone(),
            body_markdown: self.draft_body_markdown.clone(),
        });
        let draft_unchanged = self.draft_title == submitted.title
            && self.draft_body_markdown == submitted.body_markdown;
        self.title = document.title.clone();
        self.body_markdown = document.body_markdown.clone();
        self.revision = document.revision;
        self.updated_by = document.updated_by;
        self.updated_at = document.updated_at;
        self.updated_at_label = None;
        if draft_unchanged {
            self.draft_title = document.title.clone();
            self.draft_body_markdown = document.body_markdown.clone();
            self.title_edit.text = document.title;
            self.body_edit.text = document.body_markdown;
            self.dirty = false;
        } else {
            self.recompute_dirty();
        }
        self.saving = false;
        self.pending = None;
        self.pending_save_generation = None;
        self.status = if draft_unchanged {
            DocumentSaveStatus::Saved
        } else {
            DocumentSaveStatus::Idle
        };
        self.error = None;
        if draft_unchanged {
            self.autosave_dirty_since_ms = None;
        }
    }

    /// Generation-checked save completion: stale responses are ignored.
    pub fn apply_saved_generation(&mut self, document: DocumentRecord, generation: u64) -> bool {
        if self.pending_save_generation != Some(generation) {
            return false;
        }
        self.apply_saved(document);
        true
    }

    pub fn apply_saved_proto(&mut self, document: chat_proto::v1::Document) {
        self.apply_saved(DocumentRecord::from(document));
    }

    /// Failed save: clears pending, keeps drafts, marks conflict sticky.
    pub fn fail_save(&mut self, error: DomainError) {
        self.saving = false;
        self.pending = None;
        self.pending_save_generation = None;
        self.status = Self::error_status(&error);
        self.error = Some(error);
    }

    pub fn fail_save_generation(&mut self, error: DomainError, generation: u64) -> bool {
        if self.pending_save_generation != Some(generation) {
            return false;
        }
        self.fail_save(error);
        true
    }

    /// Applies a live `DOCUMENT_UPDATED` snapshot (or refreshed server doc).
    /// Rejects non-newer revisions and dirty/saving states to preserve drafts.
    pub fn apply_external_document(&mut self, latest: DocumentRecord) -> bool {
        if latest.revision <= self.revision {
            return false;
        }
        self.sync_drafts_from_edits();
        if self.dirty || self.saving {
            return false;
        }
        self.title = latest.title.clone();
        self.body_markdown = latest.body_markdown.clone();
        self.revision = latest.revision;
        self.updated_by = latest.updated_by;
        self.updated_at = latest.updated_at;
        self.updated_at_label = None;
        self.draft_title = latest.title.clone();
        self.draft_body_markdown = latest.body_markdown.clone();
        self.title_edit.text = latest.title;
        self.body_edit.text = latest.body_markdown;
        self.dirty = false;
        self.saving = false;
        self.pending = None;
        self.pending_save_generation = None;
        self.confirm_cancel = false;
        self.confirm_reload = false;
        self.loaded = true;
        self.loading = false;
        self.status = DocumentSaveStatus::Idle;
        self.error = None;
        self.autosave_dirty_since_ms = None;
        true
    }

    /// Explicit conflict resolution: adopt the latest server revision while
    /// preserving the current read/edit/preview mode and discarding the stale
    /// draft. Accepts an equal revision so a sticky conflict can recover.
    pub fn reload_latest(&mut self, latest: DocumentRecord) -> bool {
        if latest.revision < self.revision {
            return false;
        }
        let mode = self.mode;
        self.title = latest.title.clone();
        self.body_markdown = latest.body_markdown.clone();
        self.revision = latest.revision;
        self.updated_by = latest.updated_by;
        self.updated_at = latest.updated_at;
        self.updated_at_label = None;
        self.draft_title = latest.title.clone();
        self.draft_body_markdown = latest.body_markdown.clone();
        self.title_edit.text = latest.title;
        self.body_edit.text = latest.body_markdown;
        self.mode = mode;
        self.dirty = false;
        self.saving = false;
        self.pending = None;
        self.pending_save_generation = None;
        self.confirm_cancel = false;
        self.confirm_reload = false;
        self.status = DocumentSaveStatus::Idle;
        self.error = None;
        self.autosave_dirty_since_ms = None;
        true
    }

    pub fn dismiss_error(&mut self) {
        if self.error.is_none() {
            return;
        }
        self.error = None;
        if matches!(
            self.status,
            DocumentSaveStatus::Error | DocumentSaveStatus::Conflict
        ) {
            self.status = DocumentSaveStatus::Idle;
        }
    }
}

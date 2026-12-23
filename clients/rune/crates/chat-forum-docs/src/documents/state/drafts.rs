//! Document draft binding, editing modes and dirty tracking.

use rune::TextEdit;

use crate::error::{DomainError, DomainResult};

use super::types::{DocumentMode, DocumentSaveStatus, DocumentState};

impl DocumentState {
    /// Pulls the latest text from Rune `TextEdit` bindings into drafts and
    /// recomputes dirty flags. Call before save/selectors/mode changes.
    pub fn sync_drafts_from_edits(&mut self) {
        let next_title = self.title_edit.text.clone();
        let next_body = self.body_edit.text.clone();
        if next_title != self.draft_title {
            self.draft_title = next_title;
            if self.error.as_ref().and_then(|e| e.field.as_deref()) == Some("title")
                && self
                    .error
                    .as_ref()
                    .map(|e| e.reason != "conflict")
                    .unwrap_or(false)
            {
                self.error = None;
                if self.status == DocumentSaveStatus::Error {
                    self.status = DocumentSaveStatus::Idle;
                }
            }
        }
        if next_body != self.draft_body_markdown {
            self.draft_body_markdown = next_body;
            if self.error.as_ref().and_then(|e| e.field.as_deref()) == Some("body_markdown")
                && self
                    .error
                    .as_ref()
                    .map(|e| e.reason != "conflict")
                    .unwrap_or(false)
            {
                self.error = None;
                if self.status == DocumentSaveStatus::Error {
                    self.status = DocumentSaveStatus::Idle;
                }
            }
        }
        self.recompute_dirty();
    }

    pub(super) fn recompute_dirty(&mut self) {
        let was_dirty = self.dirty;
        self.dirty =
            self.draft_title != self.title || self.draft_body_markdown != self.body_markdown;
        if self.dirty && !was_dirty && self.autosave_dirty_since_ms.is_none() {
            self.autosave_dirty_since_ms = Some(self.edit_clock_ms);
        }
        if !self.dirty {
            self.autosave_dirty_since_ms = None;
            self.confirm_cancel = false;
            self.confirm_reload = false;
        }
    }

    /// Arms autosave from a bound Rune `TextEdit` mutation (view `on_edit`).
    pub fn title_edit_input(&mut self) -> &mut TextEdit {
        self.arm_edit_binding();
        &mut self.title_edit
    }

    /// Arms autosave from a bound Rune `TextEdit` mutation (view `on_edit`).
    pub fn body_edit_input(&mut self) -> &mut TextEdit {
        self.arm_edit_binding();
        &mut self.body_edit
    }

    pub(super) fn arm_edit_binding(&mut self) {
        if self.can_edit
            && self.mode == DocumentMode::Edit
            && self.autosave_dirty_since_ms.is_none()
        {
            self.autosave_dirty_since_ms = Some(self.edit_clock_ms);
        }
    }

    pub(super) fn set_error(&mut self, error: DomainError, status: DocumentSaveStatus) {
        self.error = Some(error);
        self.status = status;
    }

    pub(super) fn error_status(error: &DomainError) -> DocumentSaveStatus {
        if error.reason == "conflict" {
            DocumentSaveStatus::Conflict
        } else {
            DocumentSaveStatus::Error
        }
    }

    /// Enter edit mode; read-only viewers get `permission_denied/not_allowed`.
    pub fn enter_edit(&mut self) -> DomainResult<()> {
        if !self.can_edit {
            let error = DomainError::permission_denied("not_allowed");
            self.error = Some(error.clone());
            return Err(error);
        }
        if self.mode == DocumentMode::Edit {
            return Ok(());
        }
        self.sync_drafts_from_edits();
        if self.mode == DocumentMode::Read {
            // Opening edit starts from the last saved snapshot.
            self.draft_title = self.title.clone();
            self.draft_body_markdown = self.body_markdown.clone();
            self.title_edit.text = self.title.clone();
            self.body_edit.text = self.body_markdown.clone();
            self.dirty = false;
        }
        self.mode = DocumentMode::Edit;
        self.error = None;
        if self.status != DocumentSaveStatus::Conflict {
            self.status = DocumentSaveStatus::Idle;
        }
        Ok(())
    }

    /// Leave edit mode and restore the saved snapshot. Refuses when dirty
    /// (sets `confirm_cancel` for the UI confirmation) or when a save is in
    /// flight. Never clears `saving`/`pending`.
    pub fn cancel_edit(&mut self) -> bool {
        self.sync_drafts_from_edits();
        if self.saving {
            return false;
        }
        if self.dirty {
            self.confirm_cancel = true;
            return false;
        }
        self.restore_saved_read()
    }

    /// Explicitly discards a dirty draft (requires user confirmation in UI).
    pub fn confirm_cancel_edit(&mut self) -> bool {
        self.sync_drafts_from_edits();
        if self.saving {
            return false;
        }
        self.confirm_cancel = false;
        self.restore_saved_read()
    }

    /// Keep editing after a dirty-cancel confirmation prompt.
    pub fn dismiss_cancel_edit(&mut self) {
        self.confirm_cancel = false;
    }

    pub fn dismiss_reload_confirm(&mut self) {
        self.confirm_reload = false;
    }

    pub(super) fn restore_saved_read(&mut self) -> bool {
        self.mode = DocumentMode::Read;
        self.draft_title = self.title.clone();
        self.draft_body_markdown = self.body_markdown.clone();
        self.title_edit.text = self.title.clone();
        self.body_edit.text = self.body_markdown.clone();
        self.dirty = false;
        // Never clear `saving`/`pending`: an in-flight save completion still
        // owns its generation and applies its authoritative snapshot.
        self.status = DocumentSaveStatus::Idle;
        self.error = None;
        self.autosave_dirty_since_ms = None;
        self.confirm_cancel = false;
        true
    }

    /// Sets read/edit/preview with the web's dirty guards.
    /// Preview never mutates the saved source; returning to read requires clean.
    pub fn set_mode(&mut self, mode: DocumentMode) -> bool {
        self.sync_drafts_from_edits();
        match mode {
            DocumentMode::Edit => self.enter_edit().is_ok(),
            DocumentMode::Preview => {
                // Preview never mutates source and is available read-only.
                if self.mode == DocumentMode::Read && self.dirty {
                    return false;
                }
                self.mode = DocumentMode::Preview;
                self.error = None;
                true
            }
            DocumentMode::Read => {
                if self.dirty || self.saving {
                    return false;
                }
                self.draft_title = self.title.clone();
                self.draft_body_markdown = self.body_markdown.clone();
                self.title_edit.text = self.title.clone();
                self.body_edit.text = self.body_markdown.clone();
                self.mode = DocumentMode::Read;
                self.error = None;
                self.status = DocumentSaveStatus::Idle;
                self.autosave_dirty_since_ms = None;
                true
            }
        }
    }

    pub fn edit_title(&mut self, title: &str) -> bool {
        if !self.can_edit || self.mode == DocumentMode::Read {
            return false;
        }
        self.draft_title = title.to_owned();
        self.title_edit.text = title.to_owned();
        self.recompute_dirty();
        if self.error.as_ref().and_then(|e| e.field.as_deref()) == Some("title")
            && self
                .error
                .as_ref()
                .map(|e| e.reason != "conflict")
                .unwrap_or(false)
        {
            self.error = None;
        }
        if self.status != DocumentSaveStatus::Conflict && self.status != DocumentSaveStatus::Pending
        {
            self.status = DocumentSaveStatus::Idle;
        }
        true
    }

    pub fn edit_body(&mut self, body_markdown: &str) -> bool {
        if !self.can_edit || self.mode == DocumentMode::Read {
            return false;
        }
        self.draft_body_markdown = body_markdown.to_owned();
        self.body_edit.text = body_markdown.to_owned();
        self.recompute_dirty();
        if self.error.as_ref().and_then(|e| e.field.as_deref()) == Some("body_markdown")
            && self
                .error
                .as_ref()
                .map(|e| e.reason != "conflict")
                .unwrap_or(false)
        {
            self.error = None;
        }
        if self.status != DocumentSaveStatus::Conflict && self.status != DocumentSaveStatus::Pending
        {
            self.status = DocumentSaveStatus::Idle;
        }
        true
    }

    pub fn note_edit(&mut self, now_ms: u64) {
        self.autosave_dirty_since_ms = Some(now_ms);
    }

    /// Whether the optional debounce autosave should trigger a save now.
    pub fn should_autosave(&self, now_ms: u64) -> bool {
        self.autosave_enabled
            && self.dirty
            && self.mode == DocumentMode::Edit
            && self.can_edit
            && !self.saving
            && self.status != DocumentSaveStatus::Conflict
            && self
                .autosave_dirty_since_ms
                .is_some_and(|since| now_ms.saturating_sub(since) >= self.autosave_delay_ms)
    }
}

//! Document load, initialization and external snapshot entry points.

use rune::TextEdit;

use crate::documents::types::*;
use crate::error::DomainError;

use super::types::{DocumentInitOptions, DocumentMode, DocumentSaveStatus, DocumentState};

impl DocumentState {
    pub fn new(room_id: impl Into<String>) -> Self {
        let room_id = room_id.into();
        Self {
            loading: false,
            loaded: false,
            room_id,
            title: String::new(),
            body_markdown: String::new(),
            revision: 1,
            updated_by: String::new(),
            updated_at: None,
            updated_at_label: None,
            draft_title: String::new(),
            draft_body_markdown: String::new(),
            mode: DocumentMode::Read,
            dirty: false,
            saving: false,
            status: DocumentSaveStatus::Idle,
            error: None,
            can_edit: true,
            pending: None,
            title_edit: TextEdit::default(),
            body_edit: TextEdit::default(),
            autosave_enabled: false,
            autosave_delay_ms: 1500,
            autosave_dirty_since_ms: None,
            edit_clock_ms: 0,
            save_generation: 0,
            pending_save_generation: None,
            confirm_cancel: false,
            pending_link: None,
            confirm_reload: false,
            pending_effect: None,
        }
    }

    pub fn from_record(record: DocumentRecord, options: DocumentInitOptions) -> Self {
        let mut state = Self::new(record.room_id);
        state.loading = false;
        state.loaded = true;
        state.title = record.title.clone();
        state.body_markdown = record.body_markdown.clone();
        state.revision = record.revision.max(1);
        state.updated_by = record.updated_by;
        state.updated_at = record.updated_at;
        state.updated_at_label = options.updated_at_label;
        state.draft_title = record.title.clone();
        state.draft_body_markdown = record.body_markdown.clone();
        state.title_edit = TextEdit::new(record.title);
        state.body_edit = TextEdit::new(record.body_markdown);
        state.mode = options.mode;
        state.can_edit = options.can_edit;
        state
    }

    pub fn begin_loading(&mut self) {
        self.loading = true;
        self.error = None;
    }

    /// Applies `GetDocument` response (initial load or refetch). Refuses to
    /// overwrite dirty drafts or an in-flight save.
    pub fn apply_loaded(&mut self, document: DocumentRecord) -> bool {
        self.sync_drafts_from_edits();
        if self.dirty || self.saving {
            self.loading = false;
            return false;
        }
        self.loading = false;
        self.loaded = true;
        self.title = document.title.clone();
        self.body_markdown = document.body_markdown.clone();
        self.revision = document.revision.max(1);
        self.updated_by = document.updated_by;
        self.updated_at = document.updated_at;
        self.updated_at_label = None;
        self.draft_title = document.title.clone();
        self.draft_body_markdown = document.body_markdown.clone();
        self.title_edit.text = document.title;
        self.body_edit.text = document.body_markdown;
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

    pub fn apply_loaded_proto(&mut self, document: chat_proto::v1::Document) {
        self.apply_loaded(DocumentRecord::from(document));
    }

    pub fn apply_load_error(&mut self, error: DomainError) {
        self.loading = false;
        self.error = Some(error);
        self.status = DocumentSaveStatus::Error;
    }
}

//! Document action dispatch to controller effects.


use super::types::{DocumentAction, DocumentEffect, DocumentSaveStatus, DocumentState};

impl DocumentState {
    /// Applies a UI action and returns the RPC effect the controller should
    /// run (`None` for pure local transitions).
    pub fn dispatch(&mut self, action: DocumentAction) -> Option<DocumentEffect> {
        let effect = self.dispatch_inner(action);
        if effect.is_some() {
            self.pending_effect = effect.clone();
        }
        effect
    }

    pub fn take_pending_effect(&mut self) -> Option<DocumentEffect> {
        self.pending_effect.take()
    }

    fn dispatch_inner(&mut self, action: DocumentAction) -> Option<DocumentEffect> {
        match action {
            DocumentAction::SetMode(mode) => {
                self.set_mode(mode);
                None
            }
            DocumentAction::TitleChanged(value) => {
                self.edit_title(&value);
                None
            }
            DocumentAction::BodyChanged(value) => {
                self.edit_body(&value);
                None
            }
            DocumentAction::Save => {
                self.begin_save(None)
                    .ok()
                    .map(|request| DocumentEffect::UpdateDocument {
                        room_id: request.room_id,
                        base_revision: request.base_revision,
                        title: request.title,
                        body_markdown: request.body_markdown,
                    })
            }
            DocumentAction::ReloadLatest => {
                if self.saving {
                    None
                } else if self.dirty
                    && self.status != DocumentSaveStatus::Conflict
                    && !self.confirm_reload
                {
                    self.confirm_reload = true;
                    None
                } else {
                    self.confirm_reload = false;
                    Some(DocumentEffect::GetDocument {
                        room_id: self.room_id.clone(),
                    })
                }
            }
            DocumentAction::ConfirmReload => {
                if self.saving {
                    None
                } else {
                    self.confirm_reload = false;
                    Some(DocumentEffect::GetDocument {
                        room_id: self.room_id.clone(),
                    })
                }
            }
            DocumentAction::Cancel => {
                self.cancel_edit();
                None
            }
            DocumentAction::ConfirmCancel => {
                if self.confirm_cancel {
                    self.confirm_cancel_edit();
                }
                None
            }
            DocumentAction::DismissConfirm => {
                self.dismiss_cancel_edit();
                self.dismiss_reload_confirm();
                None
            }
            DocumentAction::DismissError => {
                self.dismiss_error();
                None
            }
            DocumentAction::AutosaveTick { now_ms } => {
                if self.should_autosave(now_ms) {
                    self.begin_save(None)
                        .ok()
                        .map(|request| DocumentEffect::UpdateDocument {
                            room_id: request.room_id,
                            base_revision: request.base_revision,
                            title: request.title,
                            body_markdown: request.body_markdown,
                        })
                } else {
                    None
                }
            }
        }
    }
}

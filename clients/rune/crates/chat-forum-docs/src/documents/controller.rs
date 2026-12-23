//! Async controller bridging [`DocumentState`] / [`DocumentEffect`] with real
//! `DocumentService` RPCs (`DocumentRpc`). Explicit save is always available;
//! optional debounced autosave uses the same revision-conflict path.

use crate::documents::rpc::DocumentRpc;
use crate::documents::state::*;
use crate::documents::types::DocumentRecord;
use crate::error::DomainResult;

pub struct DocumentController {
    pub state: DocumentState,
    pub rpc: DocumentRpc,
}

impl DocumentController {
    pub fn new(rpc: DocumentRpc, room_id: impl Into<String>) -> Self {
        Self {
            state: DocumentState::new(room_id),
            rpc,
        }
    }

    pub fn with_state(rpc: DocumentRpc, state: DocumentState) -> Self {
        Self { state, rpc }
    }

    /// Loads/reloads `GetDocument` for `state.room_id` (initial or forced).
    /// Never overwrites a dirty draft or in-flight save.
    pub async fn load(&mut self) -> DomainResult<()> {
        if self.state.saving {
            return Err(crate::error::DomainError::failed_precondition(
                "save_in_progress",
            ));
        }
        self.state.begin_loading();
        match self.rpc.get_document(&self.state.room_id).await {
            Ok(document) => {
                if !self.state.apply_loaded(document) {
                    return Err(crate::error::DomainError::failed_precondition(
                        "dirty_draft",
                    ));
                }
                Ok(())
            }
            Err(error) => {
                self.state.apply_load_error(error.clone());
                Err(error)
            }
        }
    }

    /// Explicit save via `UpdateDocument` with optimistic concurrency.
    pub async fn save(&mut self) -> DomainResult<()> {
        let request = self.state.begin_save(None)?;
        let generation = self.state.pending_save_generation.unwrap_or(0);
        let result = self
            .rpc
            .update_document(
                &request.room_id,
                request.base_revision,
                &request.title,
                &request.body_markdown,
            )
            .await;
        match result {
            Ok(document) => {
                self.state.apply_saved_generation(document, generation);
                Ok(())
            }
            Err(error) => {
                self.state.fail_save_generation(error.clone(), generation);
                Err(error)
            }
        }
    }

    /// Executes one dispatched effect (`GetDocument` or `UpdateDocument`).
    pub async fn apply_effect(&mut self, effect: DocumentEffect) -> DomainResult<()> {
        match effect {
            DocumentEffect::GetDocument { room_id } => {
                if self.state.saving {
                    return Err(crate::error::DomainError::failed_precondition(
                        "save_in_progress",
                    ));
                }
                self.state.begin_loading();
                match self.rpc.get_document(&room_id).await {
                    Ok(document) => {
                        if !self.state.apply_loaded(document) {
                            return Err(crate::error::DomainError::failed_precondition(
                                "dirty_draft",
                            ));
                        }
                        Ok(())
                    }
                    Err(error) => {
                        self.state.apply_load_error(error.clone());
                        Err(error)
                    }
                }
            }
            DocumentEffect::UpdateDocument {
                room_id,
                base_revision,
                title,
                body_markdown,
            } => {
                let generation = self.state.pending_save_generation.unwrap_or(0);
                let result = self
                    .rpc
                    .update_document(&room_id, base_revision, &title, &body_markdown)
                    .await;
                match result {
                    Ok(document) => {
                        self.state.apply_saved_generation(document, generation);
                        Ok(())
                    }
                    Err(error) => {
                        self.state.fail_save_generation(error.clone(), generation);
                        Err(error)
                    }
                }
            }
        }
    }

    /// Conflict recovery: reloads the latest server document, keeping the
    /// current mode and discarding a stale draft only after confirmation when
    /// the document is dirty and not already in conflict.
    pub async fn reload_latest(&mut self) -> DomainResult<()> {
        if self.state.saving {
            return Err(crate::error::DomainError::failed_precondition(
                "save_in_progress",
            ));
        }
        self.state.sync_drafts_from_edits();
        if self.state.dirty
            && self.state.status != DocumentSaveStatus::Conflict
            && !self.state.confirm_reload
        {
            self.state.confirm_reload = true;
            return Err(crate::error::DomainError::failed_precondition(
                "reload_needs_confirmation",
            ));
        }
        let latest = self.rpc.get_document(&self.state.room_id).await?;
        if !self.state.reload_latest(latest) {
            return Err(crate::error::DomainError::failed_precondition(
                "stale_revision",
            ));
        }
        Ok(())
    }

    /// Auto-save tick (no-op unless `autosave_enabled` and dirty past delay).
    pub async fn autosave_tick(&mut self, now_ms: u64) -> DomainResult<bool> {
        if !self.state.should_autosave(now_ms) {
            return Ok(false);
        }
        self.save().await?;
        Ok(true)
    }

    /// Consumes and executes any queued effect from `state.dispatch`.
    pub async fn pump_effect(&mut self) -> Option<DomainResult<()>> {
        let effect = self.state.take_pending_effect()?;
        Some(self.apply_effect(effect).await)
    }
}

/// Result payload of a single Document RPC effect; the integration layer
/// applies it to the live `DocumentState` instead of moving the state into an
/// async task (concurrent draft edits survive the round trip).
#[derive(Debug, Clone)]
pub enum DocumentRemoteOutcome {
    Loaded(DocumentRecord),
    Saved(DocumentRecord),
}

/// Executes one document effect RPC without borrowing or mutating UI state.
pub async fn execute_effect_rpc(
    rpc: &DocumentRpc,
    effect: &DocumentEffect,
) -> DomainResult<DocumentRemoteOutcome> {
    match effect {
        DocumentEffect::GetDocument { room_id } => rpc
            .get_document(room_id)
            .await
            .map(DocumentRemoteOutcome::Loaded),
        DocumentEffect::UpdateDocument {
            room_id,
            base_revision,
            title,
            body_markdown,
        } => rpc
            .update_document(room_id, *base_revision, title, body_markdown)
            .await
            .map(DocumentRemoteOutcome::Saved),
    }
}

/// Applies an RPC result to the current live state via generation/merge
/// reducers. `generation` is the pending save generation captured when the
/// UpdateDocument effect was dequeued.
pub fn apply_remote_outcome(
    state: &mut DocumentState,
    effect: &DocumentEffect,
    generation: u64,
    result: DomainResult<DocumentRemoteOutcome>,
) -> DomainResult<()> {
    match (effect, result) {
        (DocumentEffect::GetDocument { .. }, Ok(DocumentRemoteOutcome::Loaded(document))) => {
            if state.apply_loaded(document) {
                Ok(())
            } else {
                let error = crate::error::DomainError::failed_precondition("dirty_draft");
                state.loading = false;
                state.error = Some(error.clone());
                Err(error)
            }
        }
        (DocumentEffect::UpdateDocument { .. }, Ok(DocumentRemoteOutcome::Saved(document))) => {
            let _ = state.apply_saved_generation(document, generation);
            Ok(())
        }
        (DocumentEffect::GetDocument { .. }, Err(error)) => {
            state.apply_load_error(error.clone());
            Err(error)
        }
        (DocumentEffect::UpdateDocument { .. }, Err(error)) => {
            if state.fail_save_generation(error.clone(), generation) {
                Err(error)
            } else {
                // A newer save/load superseded this response; do not overwrite
                // current status with a stale error.
                Ok(())
            }
        }
        _ => Err(crate::error::DomainError::failed_precondition(
            "effect_mismatch",
        )),
    }
}

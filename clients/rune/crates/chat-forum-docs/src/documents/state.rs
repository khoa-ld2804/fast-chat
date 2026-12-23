//! Pure document state machine: drafts, explicit save, revision conflicts,
//! optional autosave policy and external snapshot application.
//!
//! Mirrors `clients/web/src/core/documents/state.ts`; realtime
//! `DOCUMENT_UPDATED` snapshots and GetDocument reloads feed
//! [`DocState::apply_external_document`] / [`DocState::reload_latest`].

mod dispatch;
mod drafts;
mod loading;
mod save;
mod types;

pub use types::{
    AutosavePolicy, DocumentAction, DocumentEffect, DocumentInitOptions, DocumentMode,
    DocumentPendingSave, DocumentSaveStatus, DocumentState,
};

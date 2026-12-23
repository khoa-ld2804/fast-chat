// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

//! Core settings state and defaults.

use super::model::*;
use super::navigation::SettingsSection;
use crate::appearance::AppearancePreferences;
use crate::push::{PushPayloadState, PushState};
use crate::settings::RuntimeSettings;
use crate::workspace::{WorkspaceGeneralDraft, WorkspaceSettings};

#[derive(Debug, Clone, PartialEq)]
pub struct SettingsState {
    pub runtime: RuntimeSettings,
    pub appearance: AppearancePreferences,
    pub push: PushState,
    pub payloads: PushPayloadState,
    pub profile: Option<UserProfile>,
    pub workspaces: Vec<WorkspaceSettings>,
    pub active_workspace_id: Option<String>,
    pub workspace_draft: Option<WorkspaceGeneralDraft>,
    pub security: SecuritySummary,
    pub sessions: Vec<SessionSummary>,
    pub preferences_version: u64,
    pub preferences_dirty: bool,
    pub pending_request_id: Option<String>,
    pub selected_section: SettingsSection,
    pub search_query: String,
    pub status: Option<StatusMessage>,
    pub system_dark: bool,
    pub loading: bool,
}

impl Default for SettingsState {
    fn default() -> Self {
        Self {
            runtime: RuntimeSettings::default(),
            appearance: AppearancePreferences::default(),
            push: PushState::default(),
            payloads: PushPayloadState::default(),
            profile: None,
            workspaces: Vec::new(),
            active_workspace_id: None,
            workspace_draft: None,
            security: SecuritySummary::default(),
            sessions: Vec::new(),
            preferences_version: 0,
            preferences_dirty: false,
            pending_request_id: None,
            selected_section: SettingsSection::Appearance,
            search_query: String::new(),
            status: None,
            system_dark: false,
            loading: false,
        }
    }
}

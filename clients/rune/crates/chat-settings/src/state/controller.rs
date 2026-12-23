// ---------------------------------------------------------------------------
//! Settings host trait and async RPC controller.

use std::time::{SystemTime, UNIX_EPOCH};

use chat_core::ChatRpc;
use chat_core::proto;

use super::model::*;
use super::settings::SettingsState;
use super::storage::{
    MemorySettingsStorage, PersistedSettings, SettingsStorage, restore_into_state,
};
use crate::appearance::AppearancePreferences;
use crate::error::SettingsError;
use crate::push::{PushPayload, PushPlatformId, PushRegistration};
use crate::rpc;
use crate::workspace::{WorkspaceGeneralDraft, WorkspaceSettings};

// ---------------------------------------------------------------------------
// Host trait + controller
// ---------------------------------------------------------------------------

/// Anything the settings view can render and mutate (plain state or
/// [`SettingsController`]).
pub trait SettingsHost {
    fn settings(&self) -> &SettingsState;
    fn settings_mut(&mut self) -> &mut SettingsState;

    fn apply(&mut self, action: Action) {
        let _ = SettingsState::apply(self.settings_mut(), action);
    }
}

impl SettingsHost for SettingsState {
    fn settings(&self) -> &SettingsState {
        self
    }

    fn settings_mut(&mut self) -> &mut SettingsState {
        self
    }

    fn apply(&mut self, action: Action) {
        let _ = SettingsState::apply(self, action);
    }
}

/// Stateful settings controller: persistence + RPC integration via [`ChatRpc`].
pub struct SettingsController {
    state: SettingsState,
    storage: Box<dyn SettingsStorage>,
    rpc: Option<ChatRpc>,
    request_counter: u64,
    last_attempted_appearance: Option<AppearancePreferences>,
    last_attempted_version: Option<u64>,
}

impl SettingsController {
    /// Load persisted settings from `storage`; corrupt JSON is quarantined and
    /// surfaced as an error status while defaults are restored.
    pub fn new(storage: Box<dyn SettingsStorage>) -> Self {
        let mut state = SettingsState::default();
        let mut status = None;
        match storage.load() {
            Ok(json) => match PersistedSettings::decode_checked(json.as_deref()) {
                Ok(stored) => restore_into_state(&mut state, stored),
                Err(err) => {
                    let backup = storage.quarantine().ok().flatten();
                    let detail = match backup {
                        Some(path) => format!(
                            "Settings file was corrupt ({err}); backup saved to {} and defaults restored.",
                            path.display()
                        ),
                        None => format!("Could not load settings: {err}"),
                    };
                    status = Some(StatusMessage::error(detail));
                }
            },
            Err(err) => {
                status = Some(StatusMessage::error(format!(
                    "Could not load settings: {err}"
                )));
            }
        }
        state.status = status;
        Self {
            state,
            storage,
            rpc: None,
            request_counter: 1,
            last_attempted_appearance: None,
            last_attempted_version: None,
        }
    }

    pub fn in_memory() -> Self {
        Self::new(Box::new(MemorySettingsStorage::new()))
    }

    pub fn with_rpc(mut self, rpc: ChatRpc) -> Self {
        self.rpc = Some(rpc);
        self
    }

    pub fn set_rpc(&mut self, rpc: Option<ChatRpc>) {
        self.rpc = rpc;
    }

    pub fn state(&self) -> &SettingsState {
        &self.state
    }

    pub fn state_mut(&mut self) -> &mut SettingsState {
        &mut self.state
    }

    pub fn into_state(self) -> SettingsState {
        self.state
    }

    /// Persist runtime settings + appearance + push registration.
    pub fn persist(&self) -> Result<(), SettingsError> {
        let persisted = PersistedSettings::from(&self.state);
        self.storage.save(&persisted.encode())
    }

    /// Apply an action and persist when it changed persisted data.
    pub fn dispatch(&mut self, action: Action) -> Result<(), SettingsError> {
        let before = PersistedSettings::from(&self.state);
        let result = self.state.apply(action);
        let after = PersistedSettings::from(&self.state);
        if before != after {
            if let Err(err) = self.persist() {
                self.state.status = Some(StatusMessage::error(format!(
                    "Could not save settings: {err}"
                )));
                return Err(err);
            }
        }
        result
    }

    fn require_rpc(&self) -> Result<&ChatRpc, SettingsError> {
        self.rpc
            .as_ref()
            .ok_or_else(|| SettingsError::Core("no RPC client configured".into()))
    }

    /// Generate an idempotency key matching `[A-Za-z0-9_-]{1,64}`.
    pub fn next_request_id(&mut self) -> String {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let counter = self.request_counter;
        self.request_counter = self.request_counter.wrapping_add(1);
        let pid = std::process::id();
        let id = format!("rune_{now_ms:x}_{counter:x}_{pid:x}");
        id.chars().take(64).collect()
    }

    /// `GetMe` — load own profile; updates the profile draft + security hook.
    pub async fn load_profile(&mut self) -> Result<UserProfile, SettingsError> {
        let rpc = self.require_rpc()?;
        let user = rpc::get_me(rpc).await?;
        let profile = UserProfile::from(user);
        self.dispatch(Action::SetUserProfile(profile.clone()))?;
        Ok(profile)
    }

    /// `GetPreferences` — load remote appearance; keeps a dirty local draft.
    pub async fn load_preferences(&mut self) -> Result<(), SettingsError> {
        let rpc = self.require_rpc()?;
        let prefs = rpc::get_preferences(rpc)
            .await
            .map_err(SettingsError::from_preferences_core)?;
        let version = prefs.version;
        let appearance = match prefs.appearance.as_ref() {
            Some(raw) => AppearancePreferences::try_from_proto(raw)?,
            None => {
                return Err(SettingsError::InvalidPreferences {
                    field: "appearance",
                    reason: "invalid_preferences",
                    limit: None,
                });
            }
        };
        if self.state.preferences_dirty {
            // Rebase the pending local edit onto the observed server version.
            // Any in-flight idempotency key was computed for the old version,
            // so it must not be reused with the rebased payload.
            if self.state.preferences_version != version
                || self.last_attempted_version != Some(version)
            {
                self.state.pending_request_id = None;
                self.last_attempted_appearance = None;
                self.last_attempted_version = None;
            }
            self.state.preferences_version = version;
        } else {
            self.dispatch(Action::ApplyRemotePreferences {
                appearance,
                version,
            })?;
        }
        Ok(())
    }

    /// Prepare an idempotent `UpdatePreferences` payload for the current draft.
    pub fn prepare_preferences_update(
        &mut self,
    ) -> Result<(AppearancePreferences, u64, String), SettingsError> {
        self.state.appearance.validate_wire()?;
        let expected_version = self.state.preferences_version;
        let reuse = self.state.pending_request_id.clone().filter(|_| {
            self.last_attempted_appearance.as_ref() == Some(&self.state.appearance)
                && self.last_attempted_version == Some(expected_version)
        });
        let request_id = match reuse {
            Some(id) => id,
            None => {
                let id = self.next_request_id();
                self.state.pending_request_id = Some(id.clone());
                self.last_attempted_appearance = Some(self.state.appearance.clone());
                self.last_attempted_version = Some(expected_version);
                id
            }
        };
        Ok((self.state.appearance.clone(), expected_version, request_id))
    }

    /// `UpdatePreferences` — validated full replacement with optimistic
    /// concurrency + idempotency key.
    pub async fn save_preferences(&mut self) -> Result<proto::UserPreferences, SettingsError> {
        let rpc = self.require_rpc()?.clone();
        let (appearance, expected_version, request_id) = self.prepare_preferences_update()?;
        match rpc::update_preferences(&rpc, &appearance, expected_version, request_id).await {
            Ok(prefs) => {
                let version = prefs.version;
                let parsed = match prefs.appearance.as_ref() {
                    Some(raw) => AppearancePreferences::try_from_proto(raw),
                    None => Err(SettingsError::InvalidPreferences {
                        field: "appearance",
                        reason: "invalid_preferences",
                        limit: None,
                    }),
                };
                let returned = match parsed {
                    Ok(returned) => returned,
                    Err(err) => {
                        self.state.pending_request_id = None;
                        self.last_attempted_appearance = None;
                        self.last_attempted_version = None;
                        return Err(err);
                    }
                };
                self.last_attempted_appearance = None;
                self.last_attempted_version = None;
                // Adopt the server echo/version and persist any normalized values.
                self.dispatch(Action::ApplyRemotePreferences {
                    appearance: returned,
                    version,
                })?;
                self.state.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.state.language(),
                    "settings.statusPreferencesSaved",
                    &[],
                )));
                Ok(prefs)
            }
            Err(err) => {
                let retryable = err.retryable();
                let retry_after_ms = err.retry_after_ms();
                let text = err.to_string();
                if !retryable {
                    self.state.pending_request_id = None;
                }
                let _ = self.dispatch(Action::PreferencesSyncFailed {
                    message: text,
                    retryable,
                    retry_after_ms,
                });
                Err(err)
            }
        }
    }

    /// `ListWorkspaces` — populate workspace settings + active workspace.
    pub async fn load_workspaces(&mut self) -> Result<(), SettingsError> {
        let rpc = self.require_rpc()?;
        let (workspaces, active) = rpc::list_workspaces(rpc).await?;
        self.dispatch(Action::SetWorkspaces {
            workspaces,
            active_workspace_id: active,
        })?;
        Ok(())
    }

    /// `UpdateWorkspaceGeneral` for the active workspace draft.
    pub async fn save_workspace_general(&mut self) -> Result<WorkspaceSettings, SettingsError> {
        let rpc = self.require_rpc()?.clone();
        let workspace_id = self
            .state
            .active_workspace_id
            .clone()
            .or_else(|| self.state.active_workspace().map(|w| w.id.clone()))
            .ok_or_else(|| SettingsError::Core("no active workspace".into()))?;
        let draft = self.state.workspace_draft.clone().unwrap_or_default();
        let updated = rpc::update_workspace_general(&rpc, &workspace_id, &draft).await?;
        if updated.id.is_empty() {
            return Err(SettingsError::Core(
                "UpdateWorkspaceGeneral response missing workspace id".into(),
            ));
        }
        if let Some(existing) = self
            .state
            .workspaces
            .iter_mut()
            .find(|w| w.id == updated.id)
        {
            *existing = updated.clone();
        } else {
            self.state.workspaces.push(updated.clone());
        }
        self.state.active_workspace_id = Some(updated.id.clone());
        self.state.workspace_draft = Some(WorkspaceGeneralDraft::from_workspace(&updated));
        self.state.status = Some(StatusMessage::ok(crate::i18n::translate(
            self.state.language(),
            "settings.statusWorkspaceSaved",
            &[],
        )));
        Ok(updated)
    }

    /// `SelectWorkspace`.
    pub async fn select_workspace(&mut self, workspace_id: &str) -> Result<(), SettingsError> {
        let rpc = self.require_rpc()?.clone();
        let (active, workspace) = rpc::select_workspace(&rpc, workspace_id).await?;
        if active.is_empty() {
            return Err(SettingsError::Core(
                "SelectWorkspace response missing active_workspace_id".into(),
            ));
        }
        let Some(workspace) = workspace else {
            return Err(SettingsError::Core(
                "SelectWorkspace response missing workspace".into(),
            ));
        };
        if let Some(existing) = self
            .state
            .workspaces
            .iter_mut()
            .find(|w| w.id == workspace.id)
        {
            *existing = workspace.clone();
        } else if !workspace.id.is_empty() {
            self.state.workspaces.push(workspace);
        }
        self.dispatch(Action::SelectWorkspace(active))?;
        self.persist()
    }

    /// Security summary hook: reload sessions (+ profile when `GetMe` wired).
    pub async fn refresh_security(&mut self) -> Result<(), SettingsError> {
        let rpc = self.require_rpc()?.clone();
        let sessions = rpc::list_sessions(&rpc)
            .await
            .map_err(SettingsError::from)?
            .into_iter()
            .map(SessionSummary::from)
            .collect();
        self.dispatch(Action::SetSessions(sessions))?;
        Ok(())
    }

    /// `RegisterPushToken` — validates and registers the device token.
    pub async fn register_push(
        &mut self,
        platform: PushPlatformId,
        token: impl Into<String>,
        device_id: impl Into<String>,
    ) -> Result<(), SettingsError> {
        let registration = PushRegistration::new(platform, token, device_id)?;
        let rpc = self.require_rpc()?.clone();
        rpc::register_push_token(&rpc, &registration).await?;
        self.dispatch(Action::RegisterPush(registration))
    }

    /// `UnregisterPushToken`.
    pub async fn unregister_push(&mut self, token: &str) -> Result<(), SettingsError> {
        let rpc = self.require_rpc()?.clone();
        rpc::unregister_push_token(&rpc, token).await?;
        self.dispatch(Action::UnregisterPush(token.to_owned()))
    }

    /// Ingest a raw push payload JSON into local payload state.
    pub fn receive_push_payload_json(&mut self, raw: &str) -> Result<(), SettingsError> {
        let payload = PushPayload::parse(raw)?;
        self.dispatch(Action::ReceivePushPayload(payload))
    }
}

impl SettingsHost for SettingsController {
    fn settings(&self) -> &SettingsState {
        &self.state
    }

    fn settings_mut(&mut self) -> &mut SettingsState {
        &mut self.state
    }

    fn apply(&mut self, action: Action) {
        let _ = self.dispatch(action);
    }
}

//! Pure state queries and action application.

use super::model::*;
use super::navigation::*;
use super::settings::SettingsState;
use crate::appearance::{AppearancePreferences, DensityId};
use crate::error::SettingsError;
use crate::i18n::LanguageId;
use crate::push::PushPermission;
use crate::settings::{
    PROFILE_BIO_MAX, PROFILE_DISPLAY_NAME_MAX, PROFILE_HANDLE_MAX, PROFILE_STATUS_NOTE_MAX,
    PresenceStatus, RuntimeSettings, normalize_handle,
};
use crate::workspace::{WorkspaceGeneralDraft, WorkspaceSettings};

impl SettingsState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Resolve the active theme spec (palette + preference mode + host dark).
    pub fn active_theme(&self) -> &'static crate::theme::ThemeSpec {
        crate::theme::resolve_theme(
            self.appearance.palette,
            self.appearance.theme_mode,
            self.system_dark,
        )
    }

    pub fn active_tokens(&self) -> chat_ui::theme::ChatTokens {
        self.active_theme().tokens()
    }

    /// Runtime language used for all UI strings.
    pub fn language(&self) -> LanguageId {
        self.appearance.language
    }

    pub fn selected_meta(&self) -> &'static SettingsSectionMeta {
        self.selected_section.meta()
    }

    pub fn visible_sections(&self) -> Vec<SettingsSection> {
        search_settings_sections(&self.search_query)
    }

    /// Active workspace (matching `active_workspace_id`).
    pub fn active_workspace(&self) -> Option<&WorkspaceSettings> {
        let active = self.active_workspace_id.as_deref()?;
        self.workspaces
            .iter()
            .find(|w| w.id == active)
            .or_else(|| self.workspaces.first())
    }

    /// Apply one pure action. Returns validation errors for push/workspace
    /// input; UI-facing errors are also recorded in `status`.
    pub fn apply(&mut self, action: Action) -> Result<(), SettingsError> {
        match action {
            Action::SelectSection(section) => self.selected_section = section,
            Action::SetSearchQuery(query) => self.search_query = query,
            Action::SetSystemDark(dark) => self.system_dark = dark,
            Action::ClearStatus => self.status = None,

            Action::SetPalette(value) => self.patch_appearance(|a| a.palette = value),
            Action::SetThemeMode(value) => self.patch_appearance(|a| a.theme_mode = value),
            Action::SetRadius(value) => self.patch_appearance(|a| a.radius = value),
            Action::SetTextDensity(value) => self.patch_appearance(|a| {
                a.text_density = crate::appearance::normalize_text_density(value as f64)
            }),
            Action::SetMessageLayout(value) => self.patch_appearance(|a| a.message_layout = value),
            Action::SetBubbleStyleMine(value) => {
                self.patch_appearance(|a| a.bubble_style_mine = value)
            }
            Action::SetBubbleStyleOther(value) => {
                self.patch_appearance(|a| a.bubble_style_other = value)
            }
            Action::SetFontSizeMessage(value) => self.patch_appearance(|a| {
                a.font_size_message = crate::appearance::normalize_range(
                    value as f64,
                    crate::appearance::FONT_SIZE_MESSAGE.min as f64,
                    crate::appearance::FONT_SIZE_MESSAGE.max as f64,
                    crate::appearance::FONT_SIZE_MESSAGE.step as f64,
                    crate::appearance::FONT_SIZE_MESSAGE.default as f64,
                ) as f32
            }),
            Action::SetFontSizeUi(value) => self.patch_appearance(|a| {
                a.font_size_ui = crate::appearance::normalize_range(
                    value as f64,
                    crate::appearance::FONT_SIZE_UI.min as f64,
                    crate::appearance::FONT_SIZE_UI.max as f64,
                    crate::appearance::FONT_SIZE_UI.step as f64,
                    crate::appearance::FONT_SIZE_UI.default as f64,
                ) as f32
            }),
            Action::SetLanguage(value) => self.patch_appearance(|a| a.language = value),
            Action::SetSendMode(value) => self.patch_appearance(|a| a.send_mode = value),
            Action::SetReduceMotion(value) => self.patch_appearance(|a| a.reduce_motion = value),
            Action::SetShowTimestamps(value) => {
                self.patch_appearance(|a| a.show_timestamps = value)
            }
            Action::ResetAppearance => {
                let language = self.appearance.language;
                self.appearance = AppearancePreferences::default();
                self.appearance.language = language;
                self.mark_preferences_dirty();
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.statusAppearanceReset",
                    &[],
                )));
            }

            Action::SetUserProfile(profile) => {
                if !profile.display_name.is_empty() {
                    self.runtime.profile.display_name = profile.display_name.clone();
                }
                if !profile.handle.is_empty() {
                    self.runtime.profile.handle =
                        normalize_handle(&profile.handle, &self.runtime.profile.handle);
                }
                self.security = SecuritySummary::from(&profile);
                self.profile = Some(profile);
            }
            Action::SetDisplayName(value) => {
                self.runtime.profile.display_name =
                    value.chars().take(PROFILE_DISPLAY_NAME_MAX).collect();
            }
            Action::SetHandle(value) => {
                self.runtime.profile.handle = value.chars().take(PROFILE_HANDLE_MAX + 8).collect();
            }
            Action::SetBio(value) => {
                self.runtime.profile.bio = value.chars().take(PROFILE_BIO_MAX).collect();
            }
            Action::SetPresence(value) => self.runtime.profile.presence = value,
            Action::SetStatusNote(value) => {
                self.runtime.profile.status_note =
                    value.chars().take(PROFILE_STATUS_NOTE_MAX).collect();
            }
            Action::SaveProfile => {
                let trimmed_name = self.runtime.profile.display_name.trim().to_owned();
                self.runtime.profile.display_name = if trimmed_name.is_empty() {
                    self.profile
                        .as_ref()
                        .map(|p| p.display_name.clone())
                        .filter(|name| !name.is_empty())
                        .unwrap_or_else(|| RuntimeSettings::default().profile.display_name)
                } else {
                    trimmed_name
                        .chars()
                        .take(PROFILE_DISPLAY_NAME_MAX)
                        .collect()
                };
                let fallback = self
                    .profile
                    .as_ref()
                    .map(|p| p.handle.clone())
                    .filter(|h| !h.is_empty())
                    .unwrap_or_else(|| RuntimeSettings::default().profile.handle);
                self.runtime.profile.handle =
                    normalize_handle(&self.runtime.profile.handle, &fallback);
                self.runtime.profile.bio = self
                    .runtime
                    .profile
                    .bio
                    .trim()
                    .chars()
                    .take(PROFILE_BIO_MAX)
                    .collect();
                self.runtime.profile.status_note = self
                    .runtime
                    .profile
                    .status_note
                    .trim()
                    .chars()
                    .take(PROFILE_STATUS_NOTE_MAX)
                    .collect();
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.statusProfileSavedLocal",
                    &[],
                )));
            }
            Action::ResetProfile => {
                if let Some(profile) = &self.profile {
                    self.runtime.profile.display_name = profile.display_name.clone();
                    self.runtime.profile.handle = profile.handle.clone();
                }
                self.runtime.profile.bio.clear();
                self.runtime.profile.status_note.clear();
                self.runtime.profile.presence = PresenceStatus::Online;
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.statusProfileDiscarded",
                    &[],
                )));
            }

            Action::SetNotification(toggle, value) => match toggle {
                NotificationToggle::DirectMessages => {
                    self.runtime.notifications.direct_messages = value
                }
                NotificationToggle::Mentions => self.runtime.notifications.mentions = value,
                NotificationToggle::MessageSounds => {
                    self.runtime.notifications.message_sounds = value
                }
                NotificationToggle::DesktopAlerts => {
                    self.runtime.notifications.desktop_alerts = value
                }
                NotificationToggle::WeeklyDigest => {
                    self.runtime.notifications.weekly_digest = value
                }
            },
            Action::SetPrivacy(toggle, value) => match toggle {
                PrivacyToggle::ReadReceipts => self.runtime.privacy.read_receipts = value,
                PrivacyToggle::TypingIndicators => self.runtime.privacy.typing_indicators = value,
                PrivacyToggle::ShowPresence => self.runtime.privacy.show_presence = value,
            },
            Action::SetDmPolicy(value) => self.runtime.privacy.dm_policy = value,
            Action::SetAdvanced(toggle, value) => match toggle {
                AdvancedToggle::Telemetry => self.runtime.advanced.telemetry = value,
                AdvancedToggle::AutoDownload => self.runtime.advanced.auto_download = value,
                AdvancedToggle::DeveloperMode => self.runtime.advanced.developer_mode = value,
            },
            Action::ResetRuntimeSettings => {
                self.runtime = RuntimeSettings::default();
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.statusSettingsReset",
                    &[],
                )));
            }

            Action::SetPushPermission(permission) => {
                self.push.permission = permission;
                if matches!(permission, PushPermission::Denied) {
                    self.push.status =
                        Some("Push notifications are blocked in system settings".into());
                }
            }
            Action::RegisterPush(registration) => {
                if let Err(err) = self.push.register(registration) {
                    self.status = Some(StatusMessage::error(err.to_string()));
                    return Err(err);
                }
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.pushStatusRegistered",
                    &[],
                )));
            }
            Action::UnregisterPush(token) => {
                if let Err(err) = self.push.unregister(&token) {
                    self.status = Some(StatusMessage::error(err.to_string()));
                    return Err(err);
                }
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.pushStatusUnregistered",
                    &[],
                )));
            }
            Action::ReceivePushPayload(payload) => {
                if let Err(err) = self.payloads.receive(payload) {
                    self.status = Some(StatusMessage::error(err.to_string()));
                    return Err(err);
                }
            }
            Action::ClearPushPayload => self.payloads.clear(),

            Action::SetWorkspaces {
                workspaces,
                active_workspace_id,
            } => {
                self.workspaces = workspaces;
                self.active_workspace_id = active_workspace_id
                    .filter(|id| !id.is_empty() && self.workspaces.iter().any(|w| &w.id == id));
                if self.active_workspace_id.is_none() {
                    self.active_workspace_id = self.workspaces.first().map(|w| w.id.clone());
                }
                self.workspace_draft = self
                    .active_workspace()
                    .map(WorkspaceGeneralDraft::from_workspace);
            }
            Action::SelectWorkspace(id) => {
                if self.workspaces.iter().any(|w| w.id == id) {
                    self.active_workspace_id = Some(id);
                    self.workspace_draft = self
                        .active_workspace()
                        .map(WorkspaceGeneralDraft::from_workspace);
                }
            }
            Action::UpdateWorkspaceDraft(draft) => self.workspace_draft = Some(draft),
            Action::SaveWorkspaceGeneralDraft => {
                let Some(draft) = self.workspace_draft.clone() else {
                    return Ok(());
                };
                if let Err(message) = draft.validate() {
                    self.status = Some(StatusMessage::error(message.clone()));
                    return Err(SettingsError::Storage(message));
                }
                let Some(active_id) = self.active_workspace_id.clone() else {
                    return Ok(());
                };
                if let Some(workspace) = self.workspaces.iter_mut().find(|w| w.id == active_id) {
                    workspace.name = draft.name.trim().to_owned();
                    workspace.initials = draft.initials.trim().to_owned();
                    workspace.tone = draft.tone.trim().to_owned();
                    workspace.domain = draft.domain.trim().to_owned();
                    workspace.invite_code = draft.invite_code.trim().to_owned();
                }
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.statusWorkspaceSaved",
                    &[],
                )));
            }
            Action::SetSecuritySummary(summary) => self.security = summary,
            Action::SetSessions(sessions) => {
                self.security.active_sessions = Some(sessions.len());
                self.security.current_session_id = sessions
                    .iter()
                    .find(|session| session.current)
                    .map(|session| session.id.clone());
                self.sessions = sessions;
            }

            Action::ApplyRemotePreferences {
                appearance,
                version,
            } => {
                self.appearance = appearance;
                self.preferences_version = version;
                self.preferences_dirty = false;
                self.pending_request_id = None;
                self.status = None;
            }
            Action::PreferencesSaved { version } => {
                self.preferences_version = version;
                self.preferences_dirty = false;
                self.pending_request_id = None;
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.statusPreferencesSaved",
                    &[],
                )));
            }
            Action::PreferencesSyncFailed {
                message,
                retryable,
                retry_after_ms,
            } => {
                if !retryable {
                    self.pending_request_id = None;
                }
                let text = if retryable && retry_after_ms > 0 {
                    format!("{message} (retry in {retry_after_ms} ms)")
                } else {
                    message
                };
                self.status = Some(StatusMessage::error(text));
            }
            Action::ResetAll => {
                let system_dark = self.system_dark;
                let language = self.appearance.language;
                *self = SettingsState {
                    system_dark,
                    ..SettingsState::default()
                };
                self.appearance.language = language;
                self.preferences_dirty = true;
                self.status = Some(StatusMessage::ok(crate::i18n::translate(
                    self.language(),
                    "settings.statusResetDefaults",
                    &[],
                )));
            }
        }
        Ok(())
    }

    fn patch_appearance(&mut self, patch: impl FnOnce(&mut AppearancePreferences)) {
        let before = self.appearance.clone();
        patch(&mut self.appearance);
        if self.appearance != before {
            self.mark_preferences_dirty();
        }
    }

    fn mark_preferences_dirty(&mut self) {
        self.preferences_dirty = true;
        // A new edit invalidates the previous in-flight idempotency key.
        self.pending_request_id = None;
    }

    /// Normalized density label for the current continuous value.
    pub fn density(&self) -> DensityId {
        self.appearance.density()
    }
}

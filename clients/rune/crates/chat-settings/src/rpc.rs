//! Real RPC integration via [`chat_core::ChatRpc`] for `SessionService`,
//! `PushService` and `WorkspaceService` (proto `chat.v1`).
//!
//! The server has no `UpdateProfile`, notification-preferences, privacy or
//! blocklist RPC in `proto/chat/v1`; profile edits/notification/privacy toggles
//! persist locally (see [`crate::settings`]). Every function here maps
//! one-to-one onto an existing proto request.

use chat_core::proto;
use chat_core::{ChatRpc, CoreError};

use crate::appearance::{AppearancePreferences, validate_appearance_json_size};
use crate::error::SettingsError;
use crate::push::{PushPlatformId, PushRegistration, validate_unregister_token};
use crate::workspace::{WorkspaceGeneralDraft, WorkspaceSettings};

/// Idempotency key rule from docs/10 §3.11: 1–64 chars `[A-Za-z0-9_-]`.
pub fn validate_client_request_id(id: &str) -> Result<(), SettingsError> {
    let valid_len = (1..=64).contains(&id.len());
    let valid_chars = id
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if valid_len && valid_chars {
        Ok(())
    } else {
        Err(SettingsError::InvalidIdempotencyKey)
    }
}

/// Build an exact `UpdatePreferencesRequest` (validates appearance bounds,
/// idempotency key and canonical payload size ≤ 4 KiB).
pub fn update_preferences_request(
    appearance: &AppearancePreferences,
    expected_version: u64,
    client_request_id: impl Into<String>,
) -> Result<proto::UpdatePreferencesRequest, SettingsError> {
    let client_request_id = client_request_id.into();
    validate_client_request_id(&client_request_id)?;
    let payload = appearance.to_proto()?;
    // Same canonical-JSON byte validator as AppearancePreferences::validate_wire.
    validate_appearance_json_size(&appearance.canonical_wire_json())?;
    Ok(proto::UpdatePreferencesRequest {
        appearance: Some(payload),
        expected_version,
        client_request_id,
    })
}

/// Build a `RegisterPushTokenRequest` with exact validation, mapping the
/// platform enum to the proto `PushPlatform` value.
pub fn register_push_request(
    registration: &PushRegistration,
) -> Result<proto::RegisterPushTokenRequest, SettingsError> {
    registration.validate()?;
    let platform = match registration.platform {
        PushPlatformId::Ios => proto::PushPlatform::Ios as i32,
        PushPlatformId::Android => proto::PushPlatform::Android as i32,
        PushPlatformId::Web => proto::PushPlatform::Web as i32,
    };
    Ok(proto::RegisterPushTokenRequest {
        platform,
        token: registration.token.trim().to_owned(),
        device_id: registration.device_id.trim().to_owned(),
    })
}

/// Build an `UnregisterPushTokenRequest` (token trimmed non-empty ≤4096).
pub fn unregister_push_request(
    token: &str,
) -> Result<proto::UnregisterPushTokenRequest, SettingsError> {
    Ok(proto::UnregisterPushTokenRequest {
        token: validate_unregister_token(token)?,
    })
}

/// `SessionService.GetMe` — own profile (email/email_verified/mfa_enabled only
/// populated here). There is no `UpdateProfile` RPC.
pub async fn get_me(rpc: &ChatRpc) -> Result<proto::User, CoreError> {
    let mut client = rpc.session();
    client
        .get_me(proto::GetMeRequest {})
        .await
        .map(|response| response.into_inner())
        .map_err(CoreError::from_status)
}

/// `SessionService.GetPreferences` — full appearance DTO + version.
pub async fn get_preferences(rpc: &ChatRpc) -> Result<proto::UserPreferences, CoreError> {
    let mut client = rpc.session();
    client
        .get_preferences(proto::GetPreferencesRequest {})
        .await
        .map(|response| response.into_inner())
        .map_err(CoreError::from_status)
}

/// `SessionService.UpdatePreferences` — full replacement, optimistic version
/// (`expected_version`), idempotency key. Maps conflicts through
/// [`SettingsError::from_preferences_core`].
pub async fn update_preferences(
    rpc: &ChatRpc,
    appearance: &AppearancePreferences,
    expected_version: u64,
    client_request_id: impl Into<String>,
) -> Result<proto::UserPreferences, SettingsError> {
    let request = update_preferences_request(appearance, expected_version, client_request_id)?;
    let mut client = rpc.session();
    client
        .update_preferences(request)
        .await
        .map(|response| response.into_inner())
        .map_err(|status| SettingsError::from_preferences_core(CoreError::from_status(status)))
}

/// `SessionService.ListSessions` — for the security settings summary hook.
pub async fn list_sessions(rpc: &ChatRpc) -> Result<Vec<proto::SessionInfo>, CoreError> {
    let mut client = rpc.session();
    let response = client
        .list_sessions(proto::ListSessionsRequest {})
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    Ok(response.sessions)
}

/// `PushService.RegisterPushToken` — stores/replaces this user's token.
pub async fn register_push_token(
    rpc: &ChatRpc,
    registration: &PushRegistration,
) -> Result<(), SettingsError> {
    let request = register_push_request(registration)?;
    let mut client = rpc.push();
    client
        .register_push_token(request)
        .await
        .map_err(CoreError::from_status)?;
    Ok(())
}

/// `PushService.UnregisterPushToken` — deletes the caller-owned token row.
pub async fn unregister_push_token(rpc: &ChatRpc, token: &str) -> Result<(), SettingsError> {
    let request = unregister_push_request(token)?;
    let mut client = rpc.push();
    client
        .unregister_push_token(request)
        .await
        .map_err(CoreError::from_status)?;
    Ok(())
}

/// `WorkspaceService.ListWorkspaces` — caller-scoped workspaces + active id.
pub async fn list_workspaces(
    rpc: &ChatRpc,
) -> Result<(Vec<WorkspaceSettings>, Option<String>), CoreError> {
    let mut client = rpc.workspace();
    let response = client
        .list_workspaces(proto::ListWorkspacesRequest {})
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    let workspaces = response
        .workspaces
        .into_iter()
        .map(WorkspaceSettings::from)
        .collect();
    let active = if response.active_workspace_id.is_empty() {
        None
    } else {
        Some(response.active_workspace_id)
    };
    Ok((workspaces, active))
}

/// `WorkspaceService.GetWorkspace`.
pub async fn get_workspace(
    rpc: &ChatRpc,
    workspace_id: &str,
) -> Result<WorkspaceSettings, CoreError> {
    let mut client = rpc.workspace();
    let workspace = client
        .get_workspace(proto::GetWorkspaceRequest {
            workspace_id: workspace_id.to_owned(),
        })
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    Ok(WorkspaceSettings::from(workspace))
}

/// `WorkspaceService.UpdateWorkspaceGeneral` (empty fields keep current).
pub async fn update_workspace_general(
    rpc: &ChatRpc,
    workspace_id: &str,
    draft: &WorkspaceGeneralDraft,
) -> Result<WorkspaceSettings, SettingsError> {
    draft.validate().map_err(SettingsError::Storage)?;
    let request = draft.to_request(workspace_id);
    let mut client = rpc.workspace();
    let response = client
        .update_workspace_general(request)
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    response
        .workspace
        .map(WorkspaceSettings::from)
        .ok_or_else(|| {
            SettingsError::Core("UpdateWorkspaceGeneral response missing workspace".into())
        })
}

/// `WorkspaceService.SelectWorkspace`.
pub async fn select_workspace(
    rpc: &ChatRpc,
    workspace_id: &str,
) -> Result<(String, Option<WorkspaceSettings>), CoreError> {
    let mut client = rpc.workspace();
    let response = client
        .select_workspace(proto::SelectWorkspaceRequest {
            workspace_id: workspace_id.to_owned(),
        })
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    Ok((
        response.active_workspace_id,
        response.workspace.map(WorkspaceSettings::from),
    ))
}

/// `WorkspaceService.RenameWorkspace`.
pub async fn rename_workspace(
    rpc: &ChatRpc,
    workspace_id: &str,
    name: &str,
) -> Result<WorkspaceSettings, CoreError> {
    let mut client = rpc.workspace();
    let response = client
        .rename_workspace(proto::RenameWorkspaceRequest {
            workspace_id: workspace_id.to_owned(),
            name: name.to_owned(),
        })
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    response
        .workspace
        .map(WorkspaceSettings::from)
        .ok_or_else(|| CoreError::Protocol("RenameWorkspace response missing workspace".into()))
}

/// `WorkspaceService.DeleteWorkspace` → fallback active workspace id (if any).
pub async fn delete_workspace(
    rpc: &ChatRpc,
    workspace_id: &str,
) -> Result<Option<String>, CoreError> {
    let mut client = rpc.workspace();
    let response = client
        .delete_workspace(proto::DeleteWorkspaceRequest {
            workspace_id: workspace_id.to_owned(),
        })
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    Ok(if response.active_workspace_id.is_empty() {
        None
    } else {
        Some(response.active_workspace_id)
    })
}

/// `WorkspaceService.CreateWorkspace`.
pub async fn create_workspace(
    rpc: &ChatRpc,
    name: &str,
    initials: &str,
    tone: &str,
) -> Result<(WorkspaceSettings, Option<proto::Room>), CoreError> {
    let mut client = rpc.workspace();
    let response = client
        .create_workspace(proto::CreateWorkspaceRequest {
            name: name.to_owned(),
            initials: initials.to_owned(),
            tone: tone.to_owned(),
        })
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    let workspace = response
        .workspace
        .map(WorkspaceSettings::from)
        .ok_or_else(|| CoreError::Protocol("CreateWorkspace response missing workspace".into()))?;
    Ok((workspace, response.general_channel))
}

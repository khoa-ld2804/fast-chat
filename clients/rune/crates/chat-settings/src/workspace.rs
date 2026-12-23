//! Workspace/account settings exposed per `WorkspaceService` proto.

use chat_core::proto;
use serde::{Deserialize, Serialize};

pub const WORKSPACE_TONES: [&str; 5] = ["accent", "success", "warning", "danger", "neutral"];
pub const WORKSPACE_ROLES: [&str; 3] = ["owner", "admin", "member"];

/// Caller-scoped workspace settings (`proto::Workspace`).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSettings {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub tone: String,
    pub domain: String,
    pub invite_code: String,
    pub role: String,
    pub member_count: i32,
    pub owner_id: String,
}

impl From<proto::Workspace> for WorkspaceSettings {
    fn from(ws: proto::Workspace) -> Self {
        Self {
            id: ws.id,
            name: ws.name,
            initials: ws.initials,
            tone: if ws.tone.is_empty() {
                "accent".into()
            } else {
                ws.tone
            },
            domain: ws.domain,
            invite_code: ws.invite_code,
            role: if ws.role.is_empty() {
                "member".into()
            } else {
                ws.role
            },
            member_count: ws.member_count,
            owner_id: ws.owner_id,
        }
    }
}

impl WorkspaceSettings {
    /// Role display label (proto roles: owner | admin | member).
    pub fn role_label(&self) -> String {
        match self.role.as_str() {
            "owner" => "Owner".into(),
            "admin" => "Admin".into(),
            "member" => "Member".into(),
            other => other.to_owned(),
        }
    }

    /// Whether the caller can edit workspace general settings (owner/admin).
    pub fn can_edit_general(&self) -> bool {
        matches!(self.role.as_str(), "owner" | "admin")
    }
}

/// Editable draft for `UpdateWorkspaceGeneral` (empty keeps current).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGeneralDraft {
    pub name: String,
    pub initials: String,
    pub tone: String,
    pub domain: String,
    pub invite_code: String,
}

impl WorkspaceGeneralDraft {
    pub fn from_workspace(ws: &WorkspaceSettings) -> Self {
        Self {
            name: ws.name.clone(),
            initials: ws.initials.clone(),
            tone: ws.tone.clone(),
            domain: ws.domain.clone(),
            invite_code: ws.invite_code.clone(),
        }
    }

    /// Validate locally: tone empty or a proto tone; names trimmed ≤64 chars,
    /// initials ≤4, domain ≤64, invite code ≤32.
    pub fn validate(&self) -> Result<(), String> {
        let name = self.name.trim();
        if name.chars().count() > 64 {
            return Err("Workspace name must be 64 characters or fewer.".into());
        }
        if self.initials.trim().chars().count() > 4 {
            return Err("Initials must be 4 characters or fewer.".into());
        }
        let tone = self.tone.trim();
        if !tone.is_empty() && !WORKSPACE_TONES.contains(&tone) {
            return Err(format!("Unsupported workspace tone: {tone}"));
        }
        if self.domain.trim().chars().count() > 64 {
            return Err("Domain must be 64 characters or fewer.".into());
        }
        if self.invite_code.trim().chars().count() > 32 {
            return Err("Invite code must be 32 characters or fewer.".into());
        }
        Ok(())
    }

    /// Build the exact proto request (empty strings keep current server value).
    pub fn to_request(
        &self,
        workspace_id: impl Into<String>,
    ) -> proto::UpdateWorkspaceGeneralRequest {
        proto::UpdateWorkspaceGeneralRequest {
            workspace_id: workspace_id.into(),
            name: self.name.trim().to_owned(),
            initials: self.initials.trim().to_owned(),
            tone: self.tone.trim().to_owned(),
            domain: self.domain.trim().to_owned(),
            invite_code: self.invite_code.trim().to_owned(),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.name.trim().is_empty()
            && self.initials.trim().is_empty()
            && self.tone.trim().is_empty()
            && self.domain.trim().is_empty()
            && self.invite_code.trim().is_empty()
    }
}

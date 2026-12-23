//! Project management RBAC helpers (docs/13 §4).
//! Effective permission = workspace role + project role + visibility.

use chat_core::proto::{ProjectMemberRole, ProjectVisibility};

pub const PERM_VIEW: u32 = 1;
pub const PERM_EDIT: u32 = 2;
pub const PERM_MANAGE: u32 = 4;
pub const PERM_DELETE: u32 = 8;
pub const PERM_COMMENT_MODERATE: u32 = 16;
pub const PERM_AUDIT: u32 = 32;
pub const PERM_WATCH: u32 = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkspaceRole {
    Owner,
    Admin,
    Member,
}

impl WorkspaceRole {
    pub fn is_admin(self) -> bool {
        matches!(self, WorkspaceRole::Owner | WorkspaceRole::Admin)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectRole {
    Lead,
    Editor,
    Viewer,
}

impl ProjectRole {
    pub fn from_proto(value: i32) -> Option<Self> {
        match ProjectMemberRole::try_from(value).ok()? {
            ProjectMemberRole::Lead => Some(ProjectRole::Lead),
            ProjectMemberRole::Editor => Some(ProjectRole::Editor),
            ProjectMemberRole::Viewer => Some(ProjectRole::Viewer),
            ProjectMemberRole::Unspecified => None,
        }
    }

    pub fn to_proto(self) -> ProjectMemberRole {
        match self {
            ProjectRole::Lead => ProjectMemberRole::Lead,
            ProjectRole::Editor => ProjectMemberRole::Editor,
            ProjectRole::Viewer => ProjectMemberRole::Viewer,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProjectAccessContext {
    pub visibility: ProjectVisibility,
    pub role: Option<ProjectRole>,
    pub is_workspace_member: bool,
    pub is_workspace_admin: bool,
    pub archived: bool,
}

impl ProjectAccessContext {
    pub fn from_project(
        project: &chat_core::proto::Project,
        workspace_role: WorkspaceRole,
        explicit_role: Option<ProjectRole>,
    ) -> Self {
        Self {
            visibility: ProjectVisibility::try_from(project.visibility)
                .unwrap_or(ProjectVisibility::Unspecified),
            role: explicit_role,
            is_workspace_member: true,
            is_workspace_admin: workspace_role.is_admin(),
            archived: project.status == chat_core::proto::ProjectStatus::Archived as i32,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CallerPermissions {
    pub view: bool,
    pub edit_tasks: bool,
    pub comment: bool,
    pub manage_sections: bool,
    pub manage_project: bool,
    pub manage_members: bool,
    pub delete_project: bool,
    pub moderate_comments: bool,
    pub watch: bool,
    pub join: bool,
    pub read_audit: bool,
    pub is_workspace_admin: bool,
    pub role: Option<ProjectRole>,
}

impl Default for CallerPermissions {
    fn default() -> Self {
        Self::none()
    }
}

impl CallerPermissions {
    pub const fn none() -> Self {
        Self {
            view: false,
            edit_tasks: false,
            comment: false,
            manage_sections: false,
            manage_project: false,
            manage_members: false,
            delete_project: false,
            moderate_comments: false,
            watch: false,
            join: false,
            read_audit: false,
            is_workspace_admin: false,
            role: None,
        }
    }

    pub const fn all() -> Self {
        Self {
            view: true,
            edit_tasks: true,
            comment: true,
            manage_sections: true,
            manage_project: true,
            manage_members: true,
            delete_project: true,
            moderate_comments: true,
            watch: true,
            join: false,
            read_audit: true,
            is_workspace_admin: true,
            role: Some(ProjectRole::Lead),
        }
    }

    /// Decode the wire bitmask from `Project.caller_permissions` /
    /// `ProjectView.caller_permissions` / `TaskDetail.caller_permissions`.
    pub fn from_bitmask(bits: u32, archived: bool) -> Self {
        let has = |bit: u32| bits & bit != 0;
        let editable = has(PERM_EDIT) && !archived;
        let manageable = has(PERM_MANAGE) && !archived;
        let is_admin = has(PERM_MANAGE) && has(PERM_DELETE) && has(PERM_AUDIT);
        Self {
            view: has(PERM_VIEW),
            edit_tasks: editable,
            comment: editable,
            manage_sections: manageable,
            manage_project: manageable,
            manage_members: manageable,
            delete_project: has(PERM_DELETE) && !archived,
            moderate_comments: has(PERM_COMMENT_MODERATE) && !archived,
            watch: has(PERM_WATCH),
            join: false,
            read_audit: has(PERM_AUDIT),
            is_workspace_admin: is_admin,
            role: None,
        }
    }

    pub fn to_bitmask(&self) -> u32 {
        let mut bits = 0;
        if self.view {
            bits |= PERM_VIEW;
        }
        if self.edit_tasks || self.comment {
            bits |= PERM_EDIT;
        }
        if self.manage_sections || self.manage_project || self.manage_members {
            bits |= PERM_MANAGE;
        }
        if self.delete_project {
            bits |= PERM_DELETE;
        }
        if self.moderate_comments {
            bits |= PERM_COMMENT_MODERATE;
        }
        if self.watch {
            bits |= PERM_WATCH;
        }
        if self.read_audit {
            bits |= PERM_AUDIT;
        }
        bits
    }
}

pub fn permissions_for(ctx: ProjectAccessContext) -> CallerPermissions {
    let is_admin = ctx.is_workspace_admin && ctx.is_workspace_member;
    let role = ctx.role;
    let is_member = role.is_some();
    let visible = ctx.is_workspace_member
        && (ctx.visibility == ProjectVisibility::Workspace || is_member || is_admin);
    if !visible {
        return CallerPermissions::none();
    }
    let lead = is_admin || role == Some(ProjectRole::Lead);
    let editor = lead || role == Some(ProjectRole::Editor);
    let can_write = !ctx.archived;
    CallerPermissions {
        view: true,
        edit_tasks: can_write && editor,
        comment: can_write && editor,
        manage_sections: can_write && lead,
        manage_project: can_write && lead,
        manage_members: can_write && lead,
        delete_project: can_write && lead,
        moderate_comments: can_write && lead,
        watch: true,
        join: can_write
            && !is_member
            && ctx.visibility == ProjectVisibility::Workspace
            && ctx.is_workspace_member,
        read_audit: is_admin,
        is_workspace_admin: is_admin,
        role: if is_admin {
            Some(ProjectRole::Lead)
        } else {
            role
        },
    }
}

pub fn can_edit_task(perms: &CallerPermissions) -> bool {
    perms.edit_tasks
}

pub fn can_comment(perms: &CallerPermissions) -> bool {
    perms.comment
}

pub fn can_manage_project(perms: &CallerPermissions) -> bool {
    perms.manage_project
}

pub fn can_delete_project(perms: &CallerPermissions) -> bool {
    perms.delete_project
}

pub fn can_manage_members(perms: &CallerPermissions) -> bool {
    perms.manage_members
}

/// True when `actor` may edit/delete a comment authored by `author_id`
/// (docs/13 §4: own comment is authored by caller; delete also allows
/// project LEAD / workspace owner-admin via `moderate_comments`).
pub fn can_delete_comment(
    perms: &CallerPermissions,
    actor_id: &str,
    author_id: &str,
    deleted: bool,
) -> bool {
    if deleted || !perms.view || actor_id.is_empty() || author_id.is_empty() {
        return false;
    }
    actor_id == author_id || perms.moderate_comments
}

/// Backwards-compatible alias for comment mutation permission.
pub fn can_mutate_comment(
    perms: &CallerPermissions,
    actor_id: &str,
    author_id: &str,
    deleted: bool,
) -> bool {
    can_delete_comment(perms, actor_id, author_id, deleted)
}

/// Deleting a project requires typing its key (case-sensitive).
pub fn delete_confirmation_matches(key: &str, confirm_key: &str) -> bool {
    !key.is_empty() && key == confirm_key
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MembershipState {
    pub user_id: String,
    pub role: ProjectRole,
}

/// Cannot demote/remove the last project LEAD (workspace admins exempt).
pub fn validate_lead_retention(
    members: &[MembershipState],
    target_user_id: &str,
    next_role: Option<ProjectRole>,
    is_workspace_admin: bool,
) -> Result<(), &'static str> {
    let target = members.iter().find(|m| m.user_id == target_user_id);
    let target_is_lead = target.map(|m| m.role == ProjectRole::Lead).unwrap_or(false);
    if !target_is_lead {
        return Ok(());
    }
    let remaining_leads = members
        .iter()
        .filter(|m| m.user_id != target_user_id && m.role == ProjectRole::Lead)
        .count();
    if next_role == Some(ProjectRole::Lead) || remaining_leads >= 1 {
        return Ok(());
    }
    if is_workspace_admin {
        return Ok(());
    }
    Err("last_lead_required")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx(vis: ProjectVisibility, role: Option<ProjectRole>) -> ProjectAccessContext {
        ProjectAccessContext {
            visibility: vis,
            role,
            is_workspace_member: true,
            is_workspace_admin: false,
            archived: false,
        }
    }

    #[test]
    fn implicit_viewer_on_workspace_project_can_view_only() {
        let p = permissions_for(ctx(ProjectVisibility::Workspace, None));
        assert!(p.view);
        assert!(!p.edit_tasks);
        assert!(!p.comment);
        assert!(!p.manage_project);
        assert!(p.join);
    }

    #[test]
    fn private_project_invisible_to_non_members() {
        let p = permissions_for(ctx(ProjectVisibility::Private, None));
        assert_eq!(p, CallerPermissions::none());
        let admin = permissions_for(ProjectAccessContext {
            is_workspace_admin: true,
            ..ctx(ProjectVisibility::Private, None)
        });
        assert!(admin.manage_project);
        assert_eq!(admin.role, Some(ProjectRole::Lead));
        assert!(!admin.join);
    }

    #[test]
    fn viewer_member_cannot_comment_until_promoted() {
        let viewer = permissions_for(ctx(ProjectVisibility::Private, Some(ProjectRole::Viewer)));
        assert!(viewer.view && !viewer.comment && !viewer.edit_tasks);
        let editor = permissions_for(ctx(ProjectVisibility::Workspace, Some(ProjectRole::Editor)));
        assert!(editor.edit_tasks && editor.comment && !editor.manage_sections);
        let lead = permissions_for(ctx(ProjectVisibility::Workspace, Some(ProjectRole::Lead)));
        assert!(lead.manage_members && lead.delete_project && lead.moderate_comments);
        assert!(lead.read_audit == false);
    }

    #[test]
    fn archived_projects_are_read_only() {
        let p = permissions_for(ProjectAccessContext {
            archived: true,
            ..ctx(ProjectVisibility::Workspace, Some(ProjectRole::Lead))
        });
        assert!(p.view && !p.edit_tasks && !p.manage_project && !p.delete_project);
        assert!(p.manage_members == false);
    }

    #[test]
    fn bitmask_round_trip_covers_comment_moderate() {
        let lead = permissions_for(ctx(ProjectVisibility::Workspace, Some(ProjectRole::Lead)));
        let bits = lead.to_bitmask();
        assert_eq!(bits & PERM_VIEW, PERM_VIEW);
        assert_eq!(bits & PERM_EDIT, PERM_EDIT);
        assert_eq!(
            bits,
            PERM_VIEW | PERM_EDIT | PERM_MANAGE | PERM_DELETE | PERM_COMMENT_MODERATE | PERM_WATCH
        );
        let decoded = CallerPermissions::from_bitmask(bits, false);
        assert!(
            decoded.view && decoded.edit_tasks && decoded.manage_sections && decoded.delete_project
        );
        assert!(decoded.moderate_comments && decoded.watch);
    }

    #[test]
    fn last_lead_retention(/* docs/13 §4 */) {
        let members = vec![
            MembershipState {
                user_id: "u1".into(),
                role: ProjectRole::Lead,
            },
            MembershipState {
                user_id: "u2".into(),
                role: ProjectRole::Editor,
            },
        ];
        assert_eq!(
            validate_lead_retention(&members, "u1", Some(ProjectRole::Editor), false),
            Err("last_lead_required")
        );
        assert_eq!(
            validate_lead_retention(&members, "u1", Some(ProjectRole::Editor), true),
            Ok(())
        );
        assert_eq!(
            validate_lead_retention(&members, "u1", None, false),
            Err("last_lead_required")
        );
        let two = vec![
            MembershipState {
                user_id: "u1".into(),
                role: ProjectRole::Lead,
            },
            MembershipState {
                user_id: "u2".into(),
                role: ProjectRole::Lead,
            },
        ];
        assert_eq!(validate_lead_retention(&two, "u1", None, false), Ok(()));
    }

    #[test]
    fn delete_requires_exact_key_and_comment_moderation() {
        assert!(delete_confirmation_matches("OPS", "OPS"));
        assert!(!delete_confirmation_matches("OPS", "ops"));
        let editor = permissions_for(ctx(ProjectVisibility::Workspace, Some(ProjectRole::Editor)));
        let lead = permissions_for(ctx(ProjectVisibility::Workspace, Some(ProjectRole::Lead)));
        assert!(!can_mutate_comment(&editor, "u1", "u2", false));
        assert!(can_mutate_comment(&editor, "u1", "u1", false));
        assert!(can_mutate_comment(&lead, "u1", "u2", false));
        assert!(!can_mutate_comment(&lead, "u1", "u1", true));
        assert!(!can_delete_comment(&editor, "u1", "u2", false));
        assert!(can_delete_comment(&editor, "u1", "u1", false));
        assert!(!can_delete_comment(&editor, "", "u2", false));
        // Server bitmask viewers cannot delete other people's comments.
        let viewer_bits = CallerPermissions::from_bitmask(PERM_VIEW | PERM_WATCH, false);
        assert!(!can_delete_comment(&viewer_bits, "u1", "u2", false));
        assert!(can_delete_comment(&viewer_bits, "u1", "u1", false));
        // Admin bitmask (owner/admin implicit lead) can moderate any comment.
        let admin_bits = CallerPermissions::from_bitmask(
            PERM_VIEW | PERM_EDIT | PERM_MANAGE | PERM_DELETE | PERM_COMMENT_MODERATE | PERM_WATCH,
            false,
        );
        assert!(can_delete_comment(&admin_bits, "admin", "u2", false));
        assert!(!can_delete_comment(&admin_bits, "admin", "u2", true));
    }
}

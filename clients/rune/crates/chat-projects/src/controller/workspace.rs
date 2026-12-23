use std::collections::HashMap;

use chat_core::proto::{Label, Project, ProjectMember, ProjectView, Task};

use crate::events::ProjectEventSequencer;
use crate::permissions::{CallerPermissions, ProjectAccessContext, WorkspaceRole, permissions_for};
use crate::selectors::{
    BoardColumn, ListGroup, ProjectViewKind as ViewKind, TaskFilter, TaskFilterContext,
    build_board_columns, build_list_groups, filter_tasks, sort_sections,
};

use super::types::ProjectWorkspace;

impl ProjectWorkspace {
    pub fn new(view: ProjectView, members: Vec<ProjectMember>, tasks: Vec<Task>) -> Self {
        let permissions = permissions_from_view(&view);
        let activity_seq = view.activity_seq;
        let project_id = view
            .project
            .as_ref()
            .map(|p| p.id.clone())
            .unwrap_or_default();
        Self {
            view,
            tasks,
            members,
            detail: None,
            comments: Vec::new(),
            comments_cursor: None,
            sequencer: ProjectEventSequencer::new(project_id, activity_seq),
            permissions,
            view_kind: ViewKind::Board,
            filter: TaskFilter::default(),
            sort: chat_core::proto::TaskSort::Board as i32,
            selected_task_id: None,
            loading: false,
            tasks_loading: false,
            detail_loading: false,
            comments_loading: false,
            error: None,
            conflict: None,
            outbox: Vec::new(),
            needs_sync: false,
            move_snapshots: HashMap::new(),
            viewer_id: None,
            workspace_role: WorkspaceRole::Member,
        }
    }

    pub fn project(&self) -> Option<&Project> {
        self.view.project.as_ref()
    }

    pub fn project_id(&self) -> String {
        self.project().map(|p| p.id.clone()).unwrap_or_default()
    }

    pub fn sections(&self) -> Vec<chat_core::proto::ProjectSection> {
        sort_sections(&self.view.sections)
    }

    pub fn labels(&self) -> &[Label] {
        &self.view.labels
    }

    pub fn archived(&self) -> bool {
        self.project()
            .map(|p| p.status == chat_core::proto::ProjectStatus::Archived as i32)
            .unwrap_or(false)
    }

    pub fn task(&self, id: &str) -> Option<&Task> {
        self.tasks.iter().find(|t| t.id == id)
    }

    pub fn board_columns(&self, viewer: Option<&str>, today: &str) -> Vec<BoardColumn> {
        let filtered = self.filtered_tasks(viewer, today);
        build_board_columns(&self.view.sections, &filtered)
    }

    pub fn list_groups(&self, viewer: Option<&str>, today: &str) -> Vec<ListGroup> {
        let filtered = self.filtered_tasks(viewer, today);
        build_list_groups(&self.view.sections, &filtered, self.sort)
    }

    pub fn filtered_tasks(&self, viewer: Option<&str>, today: &str) -> Vec<Task> {
        let ctx = TaskFilterContext {
            sections: &self.view.sections,
            labels: &self.view.labels,
            viewer_id: viewer,
            today,
        };
        filter_tasks(&self.tasks, &self.filter, &ctx)
    }

    pub fn refresh_permissions(&mut self, workspace_role: WorkspaceRole) {
        let viewer = self.current_viewer().map(str::to_string);
        self.permissions =
            compute_permissions(&self.view, &self.members, workspace_role, viewer.as_deref());
    }

    fn current_viewer(&self) -> Option<&str> {
        self.viewer_id
            .as_deref()
            .filter(|viewer| !viewer.is_empty())
    }
}

pub(super) fn compute_permissions(
    view: &ProjectView,
    members: &[ProjectMember],
    workspace_role: WorkspaceRole,
    viewer_id: Option<&str>,
) -> CallerPermissions {
    let Some(project) = view.project.as_ref() else {
        return CallerPermissions::none();
    };
    let role = viewer_id
        .filter(|viewer| !viewer.is_empty())
        .and_then(|viewer| {
            members
                .iter()
                .find(|m| m.user_id == viewer)
                .and_then(|m| crate::permissions::ProjectRole::from_proto(m.role))
        });
    let archived = project.status == chat_core::proto::ProjectStatus::Archived as i32;
    let bits = view.caller_permissions.max(project.caller_permissions);
    let visibility = chat_core::proto::ProjectVisibility::try_from(project.visibility)
        .unwrap_or(chat_core::proto::ProjectVisibility::Unspecified);
    let accessible = workspace_role.is_admin()
        || visibility == chat_core::proto::ProjectVisibility::Workspace
        || role.is_some();
    let mut perms = if workspace_role.is_admin() {
        permissions_for(ProjectAccessContext::from_project(
            project,
            workspace_role,
            Some(crate::permissions::ProjectRole::Lead),
        ))
    } else if members.is_empty() && bits != 0 {
        // Member list may be loading/omitted; use server-effective bits but
        // still recompute archive/visibility locally.
        if accessible {
            let mut decoded = CallerPermissions::from_bitmask(bits, archived);
            decoded.role = if decoded.edit_tasks {
                Some(if decoded.manage_project {
                    crate::permissions::ProjectRole::Lead
                } else {
                    crate::permissions::ProjectRole::Editor
                })
            } else if decoded.view {
                Some(crate::permissions::ProjectRole::Viewer)
            } else {
                None
            };
            decoded
        } else {
            CallerPermissions::none()
        }
    } else {
        permissions_for(ProjectAccessContext::from_project(
            project,
            workspace_role,
            role,
        ))
    };
    perms.role = if workspace_role.is_admin() {
        Some(crate::permissions::ProjectRole::Lead)
    } else if perms.role.is_none() && perms.view && !members.is_empty() {
        role
    } else {
        perms.role
    };
    perms
}

pub(super) fn permissions_from_view(view: &ProjectView) -> CallerPermissions {
    let archived = view
        .project
        .as_ref()
        .map(|p| p.status == chat_core::proto::ProjectStatus::Archived as i32)
        .unwrap_or(false);
    let bits = view.caller_permissions.max(
        view.project
            .as_ref()
            .map(|p| p.caller_permissions)
            .unwrap_or(0),
    );
    if bits == 0 {
        return CallerPermissions::none();
    }
    let mut perms = CallerPermissions::from_bitmask(bits, archived);
    perms.role = if perms.manage_project && perms.is_workspace_admin {
        Some(crate::permissions::ProjectRole::Lead)
    } else if perms.edit_tasks {
        Some(crate::permissions::ProjectRole::Editor)
    } else {
        Some(crate::permissions::ProjectRole::Viewer)
    };
    perms
}

use chat_core::proto::{ChecklistItem, Project, Task, TaskDetail};
use rune::TextEdit;

use crate::date::now_ms;
use crate::permissions::{CallerPermissions, WorkspaceRole};
use crate::selectors::{StatusFilter, filter_my_tasks, sort_projects_for_home};
use crate::version::{ProjectError, new_client_request_id};

use super::types::*;

impl ProjectsState {
    pub fn new(
        workspace_id: impl Into<String>,
        viewer_id: Option<String>,
        workspace_role: WorkspaceRole,
    ) -> Self {
        let offset = crate::date::configured_utc_offset_minutes();
        let now = now_ms();
        let today = crate::date::today_iso_at(now, offset);
        Self {
            workspace_id: workspace_id.into(),
            viewer_id,
            workspace_role,
            today,
            now_ms: now,
            route: ProjectsRoute::Home,
            projects: Vec::new(),
            include_archived: false,
            projects_loading: false,
            projects_error: None,
            my_tasks: Vec::new(),
            my_tasks_status: StatusFilter::Open,
            notifications: Vec::new(),
            unread_notifications: 0,
            workspace: None,
            overlay: Overlay::None,
            drafts: ProjectsDrafts::default(),
            announcement: None,
            offline: false,
            mobile_column: 0,
            pending_commands: Vec::new(),
            palette: chat_ui::Palette::default(),
            theme_dark: false,
            theme_mode: chat_ui::ThemeMode::default(),
            tz_offset_minutes: offset,
            pending_project_create: None,
            pending_task_create: None,
            selection_epoch: 0,
        }
    }

    /// Current route/workspace project id (if any) for stale-result checks.
    pub fn active_project_id(&self) -> Option<&str> {
        self.workspace
            .as_ref()
            .and_then(|ws| ws.project())
            .map(|project| project.id.as_str())
            .filter(|id| !id.is_empty())
            .or_else(|| match &self.route {
                ProjectsRoute::Project(id) if !id.is_empty() => Some(id.as_str()),
                _ => None,
            })
    }

    /// Selected task id in the active workspace, if any.
    pub fn selected_task_id(&self) -> Option<&str> {
        self.workspace
            .as_ref()
            .and_then(|ws| ws.selected_task_id.as_deref())
    }

    pub fn selection_epoch(&self) -> u64 {
        self.selection_epoch
    }

    pub fn tokens(&self, system_dark: bool) -> chat_ui::ChatTokens {
        chat_ui::ChatTokens::resolve(self.palette, self.theme_mode, system_dark)
    }

    pub fn set_appearance(&mut self, palette: chat_ui::Palette, dark: bool) {
        self.palette = palette;
        self.theme_dark = dark;
        self.theme_mode = if dark {
            chat_ui::ThemeMode::Dark
        } else {
            chat_ui::ThemeMode::Light
        };
    }

    pub fn set_theme_mode(&mut self, mode: chat_ui::ThemeMode) {
        self.theme_mode = mode;
        self.theme_dark = mode.resolve(false);
    }

    /// Calendar date used consistently by view and selectors.
    pub fn today_iso(&self) -> &str {
        &self.today
    }

    /// Inject a deterministic timestamp/offset for date-sensitive behavior.
    pub fn with_now_ms(mut self, now: i64, offset_minutes: i32) -> Self {
        self.now_ms = now;
        self.tz_offset_minutes = offset_minutes;
        self.today = crate::date::today_iso_at(now, offset_minutes);
        self
    }

    /// Drain queued RPC effects for the integration layer.
    pub fn drain_commands(&mut self) -> Vec<ProjectsCommand> {
        std::mem::take(&mut self.pending_commands)
    }

    pub fn queue_command(&mut self, cmd: ProjectsCommand) {
        self.pending_commands.push(cmd);
    }

    pub fn page_mobile_column(&mut self, delta: i32) {
        let count = self
            .workspace
            .as_ref()
            .map(|w| w.view.sections.len())
            .unwrap_or(0);
        if count == 0 {
            self.mobile_column = 0;
            return;
        }
        let next = self.mobile_column as i64 + delta as i64;
        self.mobile_column = next.clamp(0, count as i64 - 1) as usize;
    }

    pub fn submit_new_project(&mut self) {
        use crate::validation::{
            is_valid_project_key, normalize_project_key, validate_project_name,
        };
        if self.pending_project_create.is_some() {
            return;
        }
        let name = self.drafts.new_project_name.text.trim().to_string();
        if validate_project_name(&name).is_err() {
            self.announcement = Some("Project name is required".into());
            return;
        }
        let mut key = normalize_project_key(&self.drafts.new_project_key.text);
        if key.is_empty() {
            let derived: String = name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .take(4)
                .collect::<String>()
                .to_uppercase();
            key = if derived.len() >= 2 {
                derived
            } else {
                "PRJ".into()
            };
        }
        if !is_valid_project_key(&key) {
            self.announcement =
                Some("Project key must be 2-6 chars A-Z/0-9 starting with a letter".into());
            return;
        }
        let description_markdown = self.drafts.new_project_description.text.trim().to_string();
        if crate::validation::validate_project_description(&description_markdown).is_err() {
            self.announcement = Some("Project description exceeds 4000 bytes".into());
            return;
        }
        let request_id = new_client_request_id();
        let cmd = ProjectsCommand::CreateProject {
            client_request_id: request_id.clone(),
            workspace_id: self.workspace_id.clone(),
            name,
            key,
            description_markdown,
            visibility: chat_core::proto::ProjectVisibility::Workspace as i32,
        };
        self.pending_commands.push(cmd);
        // Keep the draft + stable idempotency key until the create is acked.
        self.pending_project_create = Some(request_id);
        self.announcement = Some("Creating project…".into());
    }

    pub fn submit_new_task(&mut self) {
        if self.pending_task_create.is_some() {
            return;
        }
        let Some(ws) = self.workspace.as_ref() else {
            return;
        };
        let title = self.drafts.new_task_title.text.trim().to_string();
        if crate::validation::validate_task_title(&title).is_err() {
            self.announcement = Some("Task title is required".into());
            return;
        }
        let description_markdown = self.drafts.new_task_description.text.to_string();
        if crate::validation::validate_task_description(&description_markdown).is_err() {
            self.announcement = Some("Task description is too long".into());
            return;
        }
        let due_date = self.drafts.new_task_due.text.trim().to_string();
        if crate::validation::validate_due_date(&due_date).is_err() {
            self.announcement = Some("Due date must be a real date YYYY-MM-DD".into());
            return;
        }
        let project_id = ws.project_id();
        let section_id = self
            .drafts
            .new_task_section
            .clone()
            .filter(|id| ws.view.sections.iter().any(|s| &s.id == id))
            .or_else(|| {
                ws.view
                    .sections
                    .iter()
                    .filter(|s| s.kind == chat_core::proto::SectionKind::Todo as i32)
                    .min_by(|a, b| a.rank.cmp(&b.rank))
                    .map(|s| s.id.clone())
            })
            .or_else(|| ws.view.sections.first().map(|s| s.id.clone()))
            .unwrap_or_default();
        let client_request_id = new_client_request_id();
        let client_task_id = format!("tmp-{}", &client_request_id[..12]);
        self.drafts.new_task_title = TextEdit::new(title.clone());
        self.pending_commands.push(ProjectsCommand::CreateTask {
            client_request_id: client_request_id.clone(),
            client_task_id: client_task_id.clone(),
            project_id,
            section_id,
            title,
            description_markdown,
            assignee_id: self.drafts.new_task_assignee.clone().unwrap_or_default(),
            priority: chat_core::proto::TaskPriority::None as i32,
            due_date,
            label_ids: Vec::new(),
        });
        // Keep the draft + stable ids until ack; reject restores the draft.
        self.pending_task_create = Some((client_request_id, client_task_id));
        self.announcement = Some("Adding task…".into());
    }

    pub fn submit_comment(&mut self) {
        let Some(ws) = self.workspace.as_ref() else {
            return;
        };
        let Some(task_id) = ws.selected_task_id.clone() else {
            return;
        };
        if !ws.permissions.comment {
            self.announcement = Some("You do not have permission to comment".into());
            return;
        }
        let body = self.drafts.new_comment.text.trim().to_string();
        if crate::validation::validate_comment_body(&body).is_err() {
            self.announcement = Some("Comment must be 1-4000 bytes".into());
            return;
        }
        self.pending_commands.push(ProjectsCommand::CreateComment {
            task_id,
            body_markdown: body,
            client_comment_id: new_client_request_id(),
            client_request_id: new_client_request_id(),
        });
        self.drafts.new_comment = TextEdit::new("");
    }

    pub fn refresh(&mut self) {
        match &self.route {
            ProjectsRoute::Home => self.pending_commands.push(ProjectsCommand::LoadProjects {
                workspace_id: self.workspace_id.clone(),
                include_archived: self.include_archived,
            }),
            ProjectsRoute::MyTasks => self.pending_commands.push(ProjectsCommand::LoadMyTasks {
                workspace_id: self.workspace_id.clone(),
                status: self.my_tasks_status,
            }),
            ProjectsRoute::Project(id) => {
                let id = id.clone();
                self.pending_commands
                    .push(ProjectsCommand::LoadProject { project_id: id });
            }
        }
        if self.notifications.is_empty() {
            self.pending_commands
                .push(ProjectsCommand::LoadNotifications {
                    workspace_id: self.workspace_id.clone(),
                });
        }
    }

    pub fn with_today(mut self, today: impl Into<String>) -> Self {
        self.today = today.into();
        self
    }

    pub fn workspace(&self) -> Option<&ProjectWorkspace> {
        self.workspace.as_ref()
    }

    pub fn workspace_mut(&mut self) -> Option<&mut ProjectWorkspace> {
        self.workspace.as_mut()
    }

    pub(super) fn error_or_announcement(&mut self, error: &ProjectError) {
        self.announcement = Some(error.message.clone());
        if let Some(ws) = self.workspace.as_mut() {
            ws.error = Some(error.clone());
        } else {
            self.projects_error = Some(error.clone());
        }
    }

    pub fn current_permissions(&self) -> CallerPermissions {
        self.workspace
            .as_ref()
            .map(|w| w.permissions)
            .unwrap_or_else(CallerPermissions::none)
    }

    /// Projects visible on Home (active, or active+archived when toggled).
    pub fn home_projects(&self) -> Vec<Project> {
        let sorted = sort_projects_for_home(&self.projects);
        sorted
            .into_iter()
            .filter(|p| {
                if p.deleted_at.is_some() {
                    return false;
                }
                let archived = p.status == chat_core::proto::ProjectStatus::Archived as i32;
                self.include_archived || !archived
            })
            .collect()
    }

    pub fn my_task_groups(&self) -> Vec<(Project, Vec<Task>)> {
        let filtered = filter_my_tasks(&self.my_tasks, self.my_tasks_status);
        crate::selectors::group_my_tasks_by_project(&filtered, &self.projects)
    }
}

impl ProjectsState {
    /// Check whether a task may be edited under current RBAC.
    pub fn can_edit(&self) -> bool {
        self.workspace
            .as_ref()
            .map(|w| w.permissions.edit_tasks)
            .unwrap_or(false)
    }

    pub fn can_manage(&self) -> bool {
        self.workspace
            .as_ref()
            .map(|w| w.permissions.manage_project)
            .unwrap_or(false)
    }

    /// Helper for UI views: apply a checklist toggle locally.
    pub fn update_checklist_local(
        &mut self,
        item_id: &str,
        done: bool,
        version: i64,
        task_version: i64,
    ) {
        if let Some(ws) = self.workspace.as_mut() {
            if let Some(detail) = ws.detail.as_mut() {
                if let Some(item) = detail.checklist.iter_mut().find(|i| i.id == item_id) {
                    item.done = done;
                    item.version = version;
                    item.task_version = task_version;
                }
            }
        }
    }

    pub fn set_checklist(detail: &mut TaskDetail, checklist: Vec<ChecklistItem>) {
        detail.checklist = checklist;
    }
}

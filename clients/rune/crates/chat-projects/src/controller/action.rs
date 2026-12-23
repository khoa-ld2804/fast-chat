use rune::TextEdit;

use crate::selectors::ProjectViewKind as ViewKind;
use crate::version::new_client_request_id;

use super::moves::now_timestamp;
use super::outbox::*;
use super::types::*;

impl ProjectsState {
    pub fn apply_action(&mut self, action: ProjectsAction) {
        if matches!(
            &action,
            ProjectsAction::Navigate(_)
                | ProjectsAction::OpenProject(_)
                | ProjectsAction::OpenTask { .. }
                | ProjectsAction::CloseProject
                | ProjectsAction::SetFilter(_)
                | ProjectsAction::SetSort(_)
                | ProjectsAction::SelectTask(_)
                | ProjectsAction::SetIncludeArchived(_)
                | ProjectsAction::SetMyTasksStatus(_)
                | ProjectsAction::SetProjectView(_)
                | ProjectsAction::SetNewTaskSection(_)
        ) {
            self.selection_epoch = self.selection_epoch.wrapping_add(1);
        }
        if matches!(
            &action,
            ProjectsAction::ApplyMembers(_)
                | ProjectsAction::ApplyNotifications { .. }
                | ProjectsAction::ApplyMyTasks(_)
                | ProjectsAction::ApplyEvent(_)
                | ProjectsAction::ApplySync(_)
                | ProjectsAction::ApplyRealtimeEvent(_)
                | ProjectsAction::ApplyUserEvent(_)
                | ProjectsAction::OptimisticMove(_)
                | ProjectsAction::RejectMove { .. }
                | ProjectsAction::AckMove { .. }
                | ProjectsAction::UpdateTaskLocal(_)
                | ProjectsAction::DeleteTaskLocal(_)
                | ProjectsAction::CompleteOutbox { .. }
                | ProjectsAction::FailOutbox { .. }
                | ProjectsAction::SetOutbox(_)
                | ProjectsAction::SetPermissions(_)
                | ProjectsAction::SetProjectsError(_)
                | ProjectsAction::SetLoading { .. }
        ) {
            self.apply_runtime_action(action);
            return;
        }
        match action {
            ProjectsAction::Navigate(route) => {
                self.route = route;
                if !matches!(self.route, ProjectsRoute::Project(_)) {
                    self.workspace = None;
                }
                self.overlay = Overlay::None;
            }
            ProjectsAction::OpenProject(id) => {
                self.route = ProjectsRoute::Project(id.clone());
                self.overlay = Overlay::None;
                self.announcement = None;
                self.pending_commands
                    .push(ProjectsCommand::LoadProject { project_id: id });
            }
            ProjectsAction::OpenTask {
                project_id,
                task_id,
            } => {
                self.route = ProjectsRoute::Project(project_id.clone());
                self.overlay = Overlay::None;
                self.pending_commands
                    .push(ProjectsCommand::LoadProject { project_id });
                if let Some(ws) = self.workspace.as_mut() {
                    ws.selected_task_id = Some(task_id.clone());
                    ws.detail = None;
                    ws.comments.clear();
                    ws.comments_cursor = None;
                    ws.detail_loading = true;
                    ws.view_kind = ViewKind::Board;
                }
                self.pending_commands
                    .push(ProjectsCommand::LoadDetail { task_id });
            }
            ProjectsAction::CloseProject => {
                self.route = ProjectsRoute::Home;
                self.workspace = None;
                self.overlay = Overlay::None;
                self.pending_commands.push(ProjectsCommand::LoadProjects {
                    workspace_id: self.workspace_id.clone(),
                    include_archived: self.include_archived,
                });
            }
            ProjectsAction::ApplyTaskSearch => {
                let query = self.drafts.task_search.text.trim().to_string();
                if let Some(ws) = self.workspace.as_mut() {
                    ws.filter.query = query;
                }
            }
            ProjectsAction::ToggleChecklistItem(item_id) => {
                let Some(ws) = self.workspace.as_ref() else {
                    return;
                };
                let Some(detail) = ws.detail.as_ref() else {
                    return;
                };
                let Some(task) = detail.task.as_ref() else {
                    return;
                };
                if !ws.permissions.edit_tasks {
                    return;
                }
                let Some(item) = detail.checklist.iter().find(|i| i.id == item_id) else {
                    return;
                };
                let next_done = !item.done;
                let cmd = ProjectsCommand::UpdateChecklistItem {
                    item_id: item_id.clone(),
                    base_version: item.version,
                    done: Some(next_done),
                    text: None,
                    client_request_id: new_client_request_id(),
                };
                self.update_checklist_local(
                    &item_id,
                    next_done,
                    item.version + 1,
                    task.version + 1,
                );
                self.pending_commands.push(cmd);
            }
            ProjectsAction::AddChecklistItem => {
                let Some(ws) = self.workspace.as_ref() else {
                    return;
                };
                if !ws.permissions.edit_tasks {
                    return;
                }
                let Some(task_id) = ws.selected_task_id.clone() else {
                    return;
                };
                let text = self.drafts.new_checklist_item.text.trim().to_string();
                if crate::validation::validate_checklist_text(&text).is_err() {
                    return;
                }
                self.pending_commands
                    .push(ProjectsCommand::AddChecklistItem {
                        task_id,
                        text,
                        client_request_id: new_client_request_id(),
                    });
                self.drafts.new_checklist_item = TextEdit::new("");
            }
            ProjectsAction::SetMobileColumn(index) => {
                let count = self
                    .workspace
                    .as_ref()
                    .map(|w| w.view.sections.len())
                    .unwrap_or(0);
                if count > 0 {
                    self.mobile_column = index.min(count - 1);
                }
            }
            ProjectsAction::ArchiveProject(archive) => {
                if let Some(ws) = self.workspace.as_ref() {
                    if !ws.permissions.manage_project {
                        return;
                    }
                    if let (Some(p), Some(project_id)) = (ws.project(), Some(ws.project_id())) {
                        let cmd = ProjectsCommand::ArchiveProject {
                            project_id,
                            base_version: p.version,
                            archive,
                            client_request_id: new_client_request_id(),
                        };
                        self.pending_commands.push(cmd);
                    }
                }
            }
            ProjectsAction::DeleteProject => {
                if let Some(ws) = self.workspace.as_ref() {
                    if !ws.permissions.delete_project {
                        return;
                    }
                    let Some(project) = ws.project() else {
                        return;
                    };
                    let confirm_key = self.drafts.delete_confirm_key.text.trim().to_string();
                    if !crate::permissions::delete_confirmation_matches(&project.key, &confirm_key)
                    {
                        self.announcement =
                            Some(format!("Type {} to confirm deletion", project.key));
                        return;
                    }
                    self.pending_commands.push(ProjectsCommand::DeleteProject {
                        project_id: project.id.clone(),
                        base_version: project.version,
                        confirm_key,
                        client_request_id: new_client_request_id(),
                    });
                    self.overlay = Overlay::None;
                }
            }
            ProjectsAction::LeaveProject => {
                if let Some(ws) = self.workspace.as_ref() {
                    let Some(project) = ws.project() else {
                        return;
                    };
                    if let Some(viewer) = self.viewer_id.clone() {
                        self.pending_commands
                            .push(ProjectsCommand::RemoveProjectMember {
                                project_id: project.id.clone(),
                                user_id: viewer,
                                client_request_id: new_client_request_id(),
                            });
                    }
                }
            }
            ProjectsAction::SetPalette(palette) => {
                self.palette = palette;
            }
            ProjectsAction::SetThemeMode(mode) => {
                self.set_theme_mode(mode);
            }
            ProjectsAction::SetThemeDark(dark) => {
                self.set_theme_mode(if dark {
                    chat_ui::ThemeMode::Dark
                } else {
                    chat_ui::ThemeMode::Light
                });
            }
            ProjectsAction::SetIncludeArchived(include) => {
                self.include_archived = include;
            }
            ProjectsAction::SetProjectView(kind) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.view_kind = kind;
                }
            }
            ProjectsAction::SetFilter(filter) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.filter = filter;
                }
            }
            ProjectsAction::SetSort(sort) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.sort = sort;
                }
            }
            ProjectsAction::SelectTask(task_id) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.selected_task_id = task_id;
                    ws.detail = None;
                    ws.comments.clear();
                    ws.comments_cursor = None;
                    ws.detail_loading = ws.selected_task_id.is_some();
                }
            }
            ProjectsAction::OpenOverlay(overlay) => {
                self.overlay = overlay;
            }
            ProjectsAction::CloseOverlay => {
                self.overlay = Overlay::None;
            }
            ProjectsAction::SetAnnouncement(text) => {
                self.announcement = Some(text);
            }
            ProjectsAction::SubmitNewProject => self.submit_new_project(),
            ProjectsAction::SubmitNewTask => self.submit_new_task(),
            ProjectsAction::SubmitComment => self.submit_comment(),
            ProjectsAction::Refresh => self.refresh(),
            ProjectsAction::PageMobileColumn(delta) => self.page_mobile_column(delta),
            ProjectsAction::SetNewTaskSection(section_id) => {
                self.drafts.new_task_section = Some(section_id);
            }
            ProjectsAction::SetMyTasksStatus(status) => {
                self.my_tasks_status = status;
                self.pending_commands.push(ProjectsCommand::LoadMyTasks {
                    workspace_id: self.workspace_id.clone(),
                    status,
                });
            }
            ProjectsAction::ToggleWatch => {
                if let Some(ws) = self.workspace.as_ref() {
                    if let Some(task_id) = ws.selected_task_id.clone() {
                        let watching = ws
                            .detail
                            .as_ref()
                            .map(|d| d.watching)
                            .or_else(|| ws.task(&task_id).map(|t| t.watching))
                            .unwrap_or(false);
                        self.pending_commands.push(ProjectsCommand::ToggleWatch {
                            task_id: task_id.clone(),
                            watching: !watching,
                            client_request_id: new_client_request_id(),
                        });
                        if let Some(ws) = self.workspace.as_mut() {
                            if let Some(detail) = ws.detail.as_mut() {
                                detail.watching = !watching;
                            }
                            if let Some(task) = ws.tasks.iter_mut().find(|t| t.id == task_id) {
                                task.watching = !watching;
                            }
                        }
                    }
                }
            }
            ProjectsAction::DeleteSelectedTask => {
                if let Some(ws) = self.workspace.as_ref() {
                    if let Some(task_id) = ws.selected_task_id.clone() {
                        if let Some(task) = ws.task(&task_id) {
                            let cmd = ProjectsCommand::DeleteTask {
                                task_id: task_id.clone(),
                                base_version: task.version,
                                client_request_id: new_client_request_id(),
                            };
                            let old = self.pending_commands.len();
                            self.pending_commands.push(cmd);
                            let _ = old;
                        }
                    }
                }
            }
            ProjectsAction::CreateSection { name, kind } => {
                if let Some(ws) = self.workspace.as_ref() {
                    let after = ws
                        .view
                        .sections
                        .iter()
                        .max_by(|a, b| a.rank.cmp(&b.rank))
                        .map(|s| s.id.clone())
                        .unwrap_or_default();
                    self.pending_commands.push(ProjectsCommand::CreateSection {
                        client_request_id: new_client_request_id(),
                        project_id: ws.project_id(),
                        name,
                        kind,
                        after_section_id: after,
                    });
                }
            }
            ProjectsAction::DeleteLabel(label_id) => {
                self.pending_commands.push(ProjectsCommand::DeleteLabel {
                    label_id,
                    client_request_id: new_client_request_id(),
                });
            }
            ProjectsAction::MoveSection {
                section_id,
                base_version,
                after_section_id,
            } => {
                if let Some(ws) = self.workspace.as_ref() {
                    if let Some(plan) = crate::ordering::plan_section_move(
                        &ws.view.sections,
                        &section_id,
                        base_version,
                        after_section_id.as_deref(),
                    )
                    .ok()
                    {
                        let _ = plan;
                        self.pending_commands.push(ProjectsCommand::MoveSection {
                            section_id,
                            base_version,
                            client_request_id: new_client_request_id(),
                            after_section_id: after_section_id.unwrap_or_default(),
                        });
                    }
                }
            }
            ProjectsAction::MarkAllNotificationsRead => {
                self.pending_commands
                    .push(ProjectsCommand::MarkNotificationsRead {
                        ids: Vec::new(),
                        all: true,
                        client_request_id: new_client_request_id(),
                    });
                for n in self.notifications.iter_mut() {
                    if n.read_at.is_none() {
                        n.read_at = Some(now_timestamp());
                    }
                }
                self.unread_notifications = 0;
            }
            ProjectsAction::DismissNotice => {
                self.announcement = None;
            }
            ProjectsAction::ClearError => {
                self.projects_error = None;
                if let Some(ws) = self.workspace.as_mut() {
                    ws.error = None;
                }
            }
            ProjectsAction::ClearConflict => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.conflict = None;
                }
            }
            ProjectsAction::RequestReloadLatest => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.conflict = None;
                    ws.needs_sync = true;
                }
            }
            ProjectsAction::AckCreateProject { request_id } => {
                if self.pending_project_create.as_deref() == Some(request_id.as_str()) {
                    self.pending_project_create = None;
                    self.drafts.new_project_name = TextEdit::new("");
                    self.drafts.new_project_key = TextEdit::new("");
                    self.drafts.new_project_description = TextEdit::new("");
                    self.overlay = Overlay::None;
                    self.announcement = Some("Project created".into());
                }
            }
            ProjectsAction::RejectCreateProject { request_id, error } => {
                if self.pending_project_create.as_deref() == Some(request_id.as_str()) {
                    self.pending_project_create = None;
                    self.error_or_announcement(&error);
                }
            }
            ProjectsAction::AckCreateTask { request_id, .. } => {
                if self
                    .pending_task_create
                    .as_ref()
                    .is_some_and(|(pending, _)| pending == &request_id)
                {
                    self.pending_task_create = None;
                    self.drafts.new_task_title = TextEdit::new("");
                    self.drafts.new_task_description = TextEdit::new("");
                    self.drafts.new_task_due = TextEdit::new("");
                    self.drafts.new_task_section = None;
                    self.overlay = Overlay::None;
                    self.announcement = Some("Task created".into());
                }
            }
            ProjectsAction::RejectCreateTask { request_id, error } => {
                if self
                    .pending_task_create
                    .as_ref()
                    .is_some_and(|(pending, _)| pending == &request_id)
                {
                    self.pending_task_create = None;
                    self.error_or_announcement(&error);
                }
            }
            ProjectsAction::ApplyProjects(projects) => {
                self.projects = projects;
                self.projects_loading = false;
                self.projects_error = None;
            }
            ProjectsAction::ApplyProjectView {
                view,
                members,
                tasks,
            } => {
                if let ProjectsRoute::Project(selected) = &self.route {
                    if view
                        .project
                        .as_ref()
                        .is_some_and(|project| project.id != *selected)
                    {
                        return;
                    }
                }
                let mut ws = ProjectWorkspace::new(*view, members, tasks);
                ws.loading = false;
                ws.tasks_loading = false;
                ws.viewer_id = self.viewer_id.clone();
                ws.workspace_role = self.workspace_role;
                if let Some(prev) = self.workspace.take() {
                    ws.view_kind = prev.view_kind;
                    ws.filter = prev.filter;
                    ws.sort = prev.sort;
                    ws.outbox = prev.outbox;
                    ws.move_snapshots = prev.move_snapshots;
                }
                ws.permissions = recompute_permissions(
                    &ws,
                    self.workspace_role,
                    &self.projects,
                    self.viewer_id.as_deref(),
                );
                // Reconcile refetch: replay still-queued operations on top of
                // the fresh server task list before exposing the workspace.
                reapply_outbox_tasks(&mut ws);
                let load = if let Some(project) = ws.project() {
                    if project.id.is_empty() {
                        None
                    } else {
                        Some((project.id.clone(), ws.filter.clone(), ws.sort))
                    }
                } else {
                    None
                };
                self.workspace = Some(ws);
                if let Some((project_id, filter, sort)) = load {
                    self.pending_commands.push(ProjectsCommand::LoadTasks {
                        project_id,
                        filter,
                        sort,
                    });
                }
            }
            ProjectsAction::ApplyTasks(tasks) => {
                if let (Some(ws), Some(first)) = (self.workspace.as_ref(), tasks.first()) {
                    if !ws.project_id().is_empty()
                        && !first.project_id.is_empty()
                        && ws.project_id() != first.project_id
                    {
                        return;
                    }
                }
                if let Some(ws) = self.workspace.as_mut() {
                    ws.tasks = tasks;
                    ws.tasks_loading = false;
                    reapply_outbox_tasks(ws);
                }
            }
            ProjectsAction::AppendTasks(more) => {
                let ids: Vec<String> = more.iter().map(|t| t.id.clone()).collect();
                if let Some(ws) = self.workspace.as_mut() {
                    ws.tasks = crate::selectors::merge_tasks(&ws.tasks, &more);
                    for id in ids {
                        reapply_outbox_task(ws, &id);
                    }
                }
            }
            ProjectsAction::ApplyDetail { detail, comments } => {
                if let Some(ws) = self.workspace.as_ref() {
                    if let Some(task) = detail.task.as_ref() {
                        if !ws.project_id().is_empty()
                            && !task.project_id.is_empty()
                            && ws.project_id() != task.project_id
                        {
                            return;
                        }
                    }
                }
                if let Some(ws) = self.workspace.as_mut() {
                    ws.detail_loading = false;
                    ws.comments_loading = false;
                    if let Some(task) = detail.task.as_ref() {
                        ws.selected_task_id = Some(task.id.clone());
                        if let Some(existing) = ws.tasks.iter_mut().find(|t| t.id == task.id) {
                            *existing = task.clone();
                        }
                    }
                    ws.detail = Some(*detail);
                    ws.comments = comments;
                }
            }
            ProjectsAction::AppendComments {
                comments,
                next_cursor,
            } => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.comments = crate::events::merge_comment_pages(&ws.comments, &comments);
                    ws.comments_cursor = if next_cursor.is_empty() {
                        None
                    } else {
                        Some(next_cursor)
                    };
                    ws.comments_loading = false;
                }
            }
            _ => {}
        }
    }
}

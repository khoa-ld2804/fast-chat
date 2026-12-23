//! Projects command pump and results.

use super::*;

impl AppState {
    /// Serialize project commands: at most one RPC is in flight and commands
    /// run in FIFO order (stale results are checked against the selection
    /// epoch and workspace when they return).
    pub(in crate::app) fn pump_projects(&mut self) -> bool {
        if self.in_flight_project_commands > 0 || self.in_flight_project_command.is_some() {
            return false;
        }
        let Some(command) = self.projects.pending_commands.first().cloned() else {
            return false;
        };
        let Some(rt) = self.live_runtime.as_ref().map(|rt| rt.handle().clone()) else {
            return false;
        };
        let Some(api) = self.project_api.clone() else {
            return false;
        };
        let Some(tx) = self.boot.as_ref().map(|boot| boot.tx.clone()) else {
            return false;
        };
        self.projects.pending_commands.remove(0);
        let context = ProjectCommandContext {
            command: command.clone(),
            workspace_id: self.projects.workspace_id.clone(),
            selection_epoch: self.projects.selection_epoch(),
            project_id: project_command_project_id(&self.projects, &command),
            task_id: project_command_task_id(&command),
        };
        self.in_flight_project_command = Some(context.clone());
        self.in_flight_project_commands = 1;
        let waker = self.waker.clone();
        rt.spawn(async move {
            let result =
                match tokio::time::timeout(BOOT_DOMAIN_TIMEOUT, api.execute_command(command)).await
                {
                    Ok(result) => result,
                    Err(_) => Err(project_timeout_error()),
                };
            let _ = tx.send(BootEvent::ProjectCommand(ProjectCommandTask {
                context,
                result,
            }));
            if let Some(w) = waker {
                w();
            }
        });
        true
    }

    /// True when a returned project result still matches the live workspace
    /// and (for reads) current selection/filter generation.
    pub(in crate::app) fn project_context_is_current(
        &self,
        context: &ProjectCommandContext,
    ) -> bool {
        if context.workspace_id != self.projects.workspace_id {
            return false;
        }
        let stale_selection = context.selection_epoch != self.projects.selection_epoch();
        let read = matches!(
            context.command,
            ProjectsCommand::LoadProjects { .. }
                | ProjectsCommand::LoadProject { .. }
                | ProjectsCommand::LoadTasks { .. }
                | ProjectsCommand::LoadMyTasks { .. }
                | ProjectsCommand::LoadDetail { .. }
                | ProjectsCommand::LoadComments { .. }
                | ProjectsCommand::LoadNotifications { .. }
                | ProjectsCommand::SyncProject { .. }
                | ProjectsCommand::SearchTasks { .. }
        );
        if read && stale_selection {
            return false;
        }
        if let Some(project_id) = context.project_id.as_deref() {
            // Never install data/acks for project A into project B's active
            // workspace, regardless of whether the command was a read or write.
            if let Some(active) = self.projects.active_project_id() {
                if active != project_id {
                    return false;
                }
            }
            if let ProjectsRoute::Project(selected) = &self.projects.route {
                if selected != project_id {
                    return false;
                }
            }
        }
        if read {
            if let Some(task_id) = context.task_id.as_deref() {
                if matches!(
                    context.command,
                    ProjectsCommand::LoadDetail { .. } | ProjectsCommand::LoadComments { .. }
                ) {
                    if self.projects.selected_task_id() != Some(task_id) {
                        return false;
                    }
                }
            }
        }
        true
    }

    pub(in crate::app) fn apply_project_command_result(&mut self, task: ProjectCommandTask) {
        let ProjectCommandTask { context, result } = task;
        if !self.project_context_is_current(&context) {
            self.last_live_event = Some(format!(
                "stale project result ignored: {:?} (epoch {} -> {})",
                context.command,
                context.selection_epoch,
                self.projects.selection_epoch()
            ));
            return;
        }
        match result {
            Ok(outcome) => self.apply_project_outcome(&context.command, outcome),
            Err(err) => self.apply_project_error(&context.command, err),
        }
    }

    pub(in crate::app) fn apply_project_error(
        &mut self,
        command: &ProjectsCommand,
        error: ProjectError,
    ) {
        use chat_projects::ProjectsAction as Action;
        match command {
            ProjectsCommand::CreateProject {
                client_request_id, ..
            } => {
                self.projects.apply_action(Action::RejectCreateProject {
                    request_id: client_request_id.clone(),
                    error,
                });
            }
            ProjectsCommand::CreateTask {
                client_request_id, ..
            } => {
                self.projects.apply_action(Action::RejectCreateTask {
                    request_id: client_request_id.clone(),
                    error,
                });
            }
            _ => {
                let failure = BootFailure::from_project(&error);
                self.last_live_event =
                    Some(format!("project command failed: {}", failure.actionable()));
                self.projects.projects_error = Some(error);
                self.projects.announcement = Some(failure.actionable());
            }
        }
    }

    pub(in crate::app) fn apply_project_outcome(
        &mut self,
        command: &ProjectsCommand,
        outcome: chat_projects::api::CommandOutcome,
    ) {
        use chat_projects::api::CommandOutcome;
        match outcome {
            CommandOutcome::Projects(projects) => {
                self.projects
                    .apply_action(ProjectsAction::ApplyProjects(projects));
            }
            CommandOutcome::ProjectWorkspace {
                view,
                members,
                tasks,
            } => {
                self.projects
                    .apply_action(ProjectsAction::ApplyProjectView {
                        view: Box::new(view),
                        members,
                        tasks,
                    });
            }
            CommandOutcome::Tasks(tasks) => {
                self.projects
                    .apply_action(ProjectsAction::ApplyTasks(tasks));
            }
            CommandOutcome::MyTasks(tasks) => {
                self.projects
                    .apply_action(ProjectsAction::ApplyMyTasks(tasks));
            }
            CommandOutcome::Detail {
                detail, comments, ..
            } => {
                self.projects.apply_action(ProjectsAction::ApplyDetail {
                    detail: Box::new(detail),
                    comments,
                });
            }
            CommandOutcome::Comments {
                comments,
                next_cursor,
            } => {
                self.projects.apply_action(ProjectsAction::AppendComments {
                    comments,
                    next_cursor,
                });
            }
            CommandOutcome::Notifications {
                notifications,
                unread_count,
            } => {
                self.projects
                    .apply_action(ProjectsAction::ApplyNotifications {
                        notifications,
                        unread_count,
                    });
            }
            CommandOutcome::NotificationsSummary(unread_count) => {
                self.projects.unread_notifications = unread_count;
            }
            CommandOutcome::Project(_) => {
                if let ProjectsCommand::CreateProject {
                    client_request_id,
                    workspace_id,
                    ..
                } = command
                {
                    self.projects
                        .apply_action(ProjectsAction::AckCreateProject {
                            request_id: client_request_id.clone(),
                        });
                    let same_workspace = *workspace_id == self.projects.workspace_id;
                    if same_workspace {
                        self.projects
                            .pending_commands
                            .push(ProjectsCommand::LoadProjects {
                                workspace_id: workspace_id.clone(),
                                include_archived: false,
                            });
                    }
                }
            }
            CommandOutcome::Task(task) => {
                if let ProjectsCommand::CreateTask {
                    client_request_id, ..
                } = command
                {
                    let mut tasks = self
                        .projects
                        .workspace
                        .as_ref()
                        .map(|w| w.tasks.clone())
                        .unwrap_or_default();
                    tasks.push(task.clone());
                    self.projects
                        .apply_action(ProjectsAction::ApplyTasks(tasks));
                    self.projects.apply_action(ProjectsAction::AckCreateTask {
                        request_id: client_request_id.clone(),
                        task_id: task.id,
                    });
                } else {
                    self.projects
                        .apply_action(ProjectsAction::UpdateTaskLocal(Box::new(task)));
                }
            }
            CommandOutcome::Comment(comment) => {
                self.projects.apply_action(ProjectsAction::AppendComments {
                    comments: vec![comment],
                    next_cursor: String::new(),
                });
            }
            CommandOutcome::Unit => {
                if let ProjectsCommand::DeleteTask { task_id, .. } = command {
                    self.projects
                        .apply_action(ProjectsAction::DeleteTaskLocal(task_id.clone()));
                } else if let ProjectsCommand::ArchiveProject { .. }
                | ProjectsCommand::DeleteProject { .. } = command
                {
                    self.projects.apply_action(ProjectsAction::ClearConflict);
                    if matches!(command, ProjectsCommand::DeleteProject { .. }) {
                        let ws = self.projects.workspace_id.clone();
                        self.projects
                            .pending_commands
                            .push(ProjectsCommand::LoadProjects {
                                workspace_id: ws,
                                include_archived: false,
                            });
                    }
                }
            }
            other => {
                self.last_live_event = Some(format!("project outcome queued: {other:?}"));
            }
        }
    }
}

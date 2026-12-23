use chat_core::proto;

use crate::controller::ProjectsCommand;
use crate::selectors::TaskFilter;
use crate::selectors::{DueWindow, StatusFilter};
use crate::version::{ProjectError, new_client_request_id};

use super::core::ProjectApi;
/// Typed result of executing a controller [`ProjectsCommand`] over RPC.
/// Integration layers convert these into `ProjectsAction`s:
/// `ServerProjects` -> `ApplyProjects`, `ProjectWorkspace` -> `ApplyProjectView`,
/// `Tasks` -> `ApplyTasks`, `Detail` -> `ApplyDetail`, `Comments` ->
/// `AppendComments`, `Notifications` -> `ApplyNotifications`, `MyTasks` ->
/// `ApplyMyTasks`, `Sync` -> `ApplySync`, `Search` -> search results state.
#[derive(Debug, Clone)]
pub enum CommandOutcome {
    Projects(Vec<proto::Project>),
    ProjectWorkspace {
        view: proto::ProjectView,
        members: Vec<proto::ProjectMember>,
        tasks: Vec<proto::Task>,
    },
    Tasks(Vec<proto::Task>),
    MyTasks(Vec<proto::Task>),
    Detail {
        detail: proto::TaskDetail,
        comments: Vec<proto::TaskComment>,
        next_cursor: String,
    },
    Comments {
        comments: Vec<proto::TaskComment>,
        next_cursor: String,
    },
    Notifications {
        notifications: Vec<proto::Notification>,
        unread_count: u32,
    },
    NotificationsSummary(u32),
    Sync(proto::SyncProjectResponse),
    Search(Vec<proto::TaskSearchHit>),
    Project(proto::Project),
    Task(proto::Task),
    Section(proto::ProjectSection),
    Label(proto::Label),
    Comment(proto::TaskComment),
    Watch(proto::TaskWatchState),
    Checklist(proto::ChecklistItem),
    Unit,
}

pub fn filter_to_list_tasks(
    project_id: &str,
    filter: &TaskFilter,
    sort: i32,
) -> proto::ListTasksRequest {
    filter_to_list_tasks_at(project_id, filter, sort, &crate::date::local_today_iso())
}

/// Translate the client filter into the fields the proto supports exactly.
/// Filters the proto cannot express (multiple labels/priorities, assignee
/// Me/Unassigned, section kind, due-none, query) are left broad and filtered
/// locally by `selectors::filter_tasks`; never narrow to just the first value.
pub fn filter_to_list_tasks_at(
    project_id: &str,
    filter: &TaskFilter,
    sort: i32,
    today: &str,
) -> proto::ListTasksRequest {
    let status = match filter.status {
        StatusFilter::Open => proto::TaskStatusFilter::Open as i32,
        StatusFilter::Completed => proto::TaskStatusFilter::Completed as i32,
        StatusFilter::All => proto::TaskStatusFilter::All as i32,
    };
    let priority = if filter.priorities.len() == 1 {
        Some(filter.priorities[0])
    } else {
        None
    };
    let (due_before, due_after) = match filter.due {
        DueWindow::Any | DueWindow::None => (String::new(), String::new()),
        DueWindow::Overdue => (crate::date::add_days_iso(today, -1), String::new()),
        DueWindow::Today => (today.to_string(), today.to_string()),
        DueWindow::Week => (crate::date::add_days_iso(today, 7), today.to_string()),
        DueWindow::Month => (crate::date::add_days_iso(today, 30), today.to_string()),
    };
    proto::ListTasksRequest {
        project_id: project_id.to_string(),
        section_id: String::new(),
        assignee_id: match &filter.assignee {
            crate::selectors::AssigneeFilter::User(id) => id.clone(),
            _ => String::new(),
        },
        label_id: if filter.label_ids.len() == 1 {
            filter.label_ids[0].clone()
        } else {
            String::new()
        },
        priority,
        status,
        due_before,
        due_after,
        sort,
        cursor: String::new(),
        limit: 200,
    }
}

impl ProjectApi {
    /// Execute a pure-controller command against `ProjectService` (and
    /// `SearchService.SearchTasks`). Every variant maps to real proto RPCs.
    pub async fn execute_command(
        &self,
        cmd: ProjectsCommand,
    ) -> Result<CommandOutcome, ProjectError> {
        match cmd {
            ProjectsCommand::LoadProjects {
                workspace_id,
                include_archived,
            } => Ok(CommandOutcome::Projects(
                self.list_all_projects(&workspace_id, include_archived)
                    .await?,
            )),
            ProjectsCommand::LoadProject { project_id } => {
                let view = self.get_project(project_id.clone()).await?;
                let members = self.list_project_members(project_id.clone()).await?.members;
                let tasks = self
                    .fetch_all_tasks(proto::ListTasksRequest {
                        project_id,
                        status: proto::TaskStatusFilter::All as i32,
                        ..Default::default()
                    })
                    .await?;
                Ok(CommandOutcome::ProjectWorkspace {
                    view,
                    members,
                    tasks,
                })
            }
            ProjectsCommand::LoadTasks {
                project_id,
                filter,
                sort,
            } => {
                let req = filter_to_list_tasks(&project_id, &filter, sort);
                Ok(CommandOutcome::Tasks(self.fetch_all_tasks(req).await?))
            }
            ProjectsCommand::LoadMyTasks {
                workspace_id,
                status,
            } => {
                let status = match status {
                    StatusFilter::Open => proto::TaskStatusFilter::Open as i32,
                    StatusFilter::Completed => proto::TaskStatusFilter::Completed as i32,
                    StatusFilter::All => proto::TaskStatusFilter::All as i32,
                };
                Ok(CommandOutcome::MyTasks(
                    self.fetch_all_my_tasks(&workspace_id, status).await?,
                ))
            }
            ProjectsCommand::LoadDetail { task_id } => {
                let detail = self.get_task(task_id.clone()).await?;
                let page = self
                    .list_task_comments(proto::ListTaskCommentsRequest {
                        task_id,
                        cursor: String::new(),
                        limit: 200,
                    })
                    .await?;
                Ok(CommandOutcome::Detail {
                    detail,
                    comments: page.comments,
                    next_cursor: page.next_cursor,
                })
            }
            ProjectsCommand::LoadComments { task_id, cursor } => {
                let page = self
                    .list_task_comments(proto::ListTaskCommentsRequest {
                        task_id,
                        cursor,
                        limit: 200,
                    })
                    .await?;
                Ok(CommandOutcome::Comments {
                    comments: page.comments,
                    next_cursor: page.next_cursor,
                })
            }
            ProjectsCommand::LoadNotifications { workspace_id } => {
                let page = self
                    .list_notifications(proto::ListNotificationsRequest {
                        workspace_id,
                        unread_only: false,
                        cursor: String::new(),
                        limit: 25,
                    })
                    .await?;
                Ok(CommandOutcome::Notifications {
                    notifications: page.notifications,
                    unread_count: page.unread_count,
                })
            }
            ProjectsCommand::SyncProject {
                project_id,
                after_seq,
            } => Ok(CommandOutcome::Sync(
                self.sync_project_all(&project_id, after_seq).await?,
            )),
            ProjectsCommand::CreateProject {
                client_request_id,
                workspace_id,
                name,
                key,
                description_markdown,
                visibility,
            } => Ok(CommandOutcome::Project(
                self.create_project(proto::CreateProjectRequest {
                    client_request_id,
                    workspace_id,
                    name,
                    key,
                    description_markdown,
                    visibility,
                })
                .await?,
            )),
            ProjectsCommand::CreateTask {
                client_request_id,
                client_task_id,
                project_id,
                section_id,
                title,
                description_markdown,
                assignee_id,
                priority,
                due_date,
                label_ids,
            } => Ok(CommandOutcome::Task(
                self.create_task(proto::CreateTaskRequest {
                    client_request_id,
                    client_task_id,
                    project_id,
                    section_id,
                    title,
                    description_markdown,
                    assignee_id,
                    priority,
                    due_date,
                    label_ids,
                })
                .await?,
            )),
            ProjectsCommand::MoveTask {
                task_id,
                base_version,
                client_request_id,
                target_section_id,
                after_task_id,
            } => Ok(CommandOutcome::Task(
                self.move_task(proto::MoveTaskRequest {
                    task_id,
                    base_version,
                    client_request_id,
                    target_section_id,
                    after_task_id,
                })
                .await?,
            )),
            ProjectsCommand::UpdateTask {
                task_id,
                base_version,
                client_request_id,
                title,
                description_markdown,
                assignee_id,
                clear_assignee,
                priority,
                due_date,
                clear_due_date,
                label_ids,
                clear_labels,
            } => Ok(CommandOutcome::Task(
                self.update_task(proto::UpdateTaskRequest {
                    task_id,
                    base_version,
                    client_request_id,
                    title,
                    description_markdown,
                    assignee_id,
                    clear_assignee,
                    priority,
                    due_date,
                    clear_due_date,
                    label_ids,
                    clear_labels,
                })
                .await?,
            )),
            ProjectsCommand::DeleteTask {
                task_id,
                base_version,
                client_request_id,
            } => {
                self.delete_task(proto::DeleteTaskRequest {
                    task_id,
                    base_version,
                    client_request_id,
                })
                .await?;
                Ok(CommandOutcome::Unit)
            }
            ProjectsCommand::CreateComment {
                task_id,
                body_markdown,
                client_comment_id,
                client_request_id,
            } => Ok(CommandOutcome::Comment(
                self.create_task_comment(proto::CreateTaskCommentRequest {
                    task_id,
                    body_markdown,
                    client_comment_id,
                    client_request_id,
                })
                .await?,
            )),
            ProjectsCommand::DeleteComment {
                comment_id,
                base_version,
                client_request_id,
            } => Ok(CommandOutcome::Comment(
                self.delete_task_comment(proto::DeleteTaskCommentRequest {
                    comment_id,
                    base_version,
                    client_request_id,
                })
                .await?,
            )),
            ProjectsCommand::ToggleWatch {
                task_id,
                watching,
                client_request_id,
            } => Ok(CommandOutcome::Watch(
                self.toggle_task_watch(proto::ToggleTaskWatchRequest {
                    task_id,
                    watching,
                    client_request_id,
                })
                .await?,
            )),
            ProjectsCommand::MoveSection {
                section_id,
                base_version,
                client_request_id,
                after_section_id,
            } => Ok(CommandOutcome::Section(
                self.move_section(proto::MoveSectionRequest {
                    section_id,
                    base_version,
                    client_request_id,
                    after_section_id,
                })
                .await?,
            )),
            ProjectsCommand::CreateSection {
                client_request_id,
                project_id,
                name,
                kind,
                after_section_id,
            } => Ok(CommandOutcome::Section(
                self.create_section(proto::CreateSectionRequest {
                    project_id,
                    name,
                    kind,
                    after_section_id,
                    client_request_id,
                })
                .await?,
            )),
            ProjectsCommand::DeleteLabel {
                label_id,
                client_request_id,
            } => {
                self.delete_label(proto::DeleteLabelRequest {
                    label_id,
                    client_request_id,
                })
                .await?;
                Ok(CommandOutcome::Unit)
            }
            ProjectsCommand::MarkNotificationsRead {
                ids,
                all,
                client_request_id,
            } => {
                let summary = self
                    .mark_notifications_read(proto::MarkNotificationsReadRequest {
                        ids,
                        all,
                        through_created_at: None,
                        client_request_id,
                    })
                    .await?;
                Ok(CommandOutcome::NotificationsSummary(summary.unread_count))
            }
            ProjectsCommand::SearchTasks {
                query,
                workspace_id,
                project_id,
            } => {
                let resp = self
                    .search_tasks(proto::SearchTasksRequest {
                        query,
                        workspace_id,
                        project_id,
                        limit: 25,
                        cursor: String::new(),
                    })
                    .await?;
                Ok(CommandOutcome::Search(resp.hits))
            }
            ProjectsCommand::AddChecklistItem {
                task_id,
                text,
                client_request_id,
            } => Ok(CommandOutcome::Checklist(
                self.add_checklist_item(proto::AddChecklistItemRequest {
                    task_id,
                    text,
                    client_request_id,
                })
                .await?,
            )),
            ProjectsCommand::UpdateChecklistItem {
                item_id,
                base_version,
                done,
                text,
                client_request_id,
            } => Ok(CommandOutcome::Checklist(
                self.update_checklist_item(proto::UpdateChecklistItemRequest {
                    item_id,
                    base_version,
                    client_request_id,
                    text,
                    done,
                })
                .await?,
            )),
            ProjectsCommand::ArchiveProject {
                project_id,
                base_version,
                archive,
                client_request_id,
            } => {
                let project = if archive {
                    self.archive_project(proto::ArchiveProjectRequest {
                        project_id,
                        base_version,
                        client_request_id,
                    })
                    .await?
                } else {
                    self.unarchive_project(proto::UnarchiveProjectRequest {
                        project_id,
                        base_version,
                        client_request_id,
                    })
                    .await?
                };
                Ok(CommandOutcome::Project(project))
            }
            ProjectsCommand::DeleteProject {
                project_id,
                base_version,
                confirm_key,
                client_request_id,
            } => {
                self.delete_project(proto::DeleteProjectRequest {
                    project_id,
                    base_version,
                    client_request_id,
                    confirm_key,
                })
                .await?;
                Ok(CommandOutcome::Unit)
            }
            ProjectsCommand::UpdateProject {
                project_id,
                base_version,
                client_request_id,
                name,
                visibility,
            } => Ok(CommandOutcome::Project(
                self.update_project(proto::UpdateProjectRequest {
                    project_id,
                    base_version,
                    client_request_id,
                    name,
                    description_markdown: None,
                    visibility,
                    lead_id: None,
                })
                .await?,
            )),
            ProjectsCommand::RemoveProjectMember {
                project_id,
                user_id,
                client_request_id,
            } => {
                self.remove_project_member(proto::RemoveProjectMemberRequest {
                    project_id,
                    user_id,
                    client_request_id,
                })
                .await?;
                Ok(CommandOutcome::Unit)
            }
        }
    }

    /// Generate a fresh stable request id for a new command.
    pub fn request_id() -> String {
        new_client_request_id()
    }
}

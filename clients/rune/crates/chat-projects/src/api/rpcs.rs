use chat_core::proto;

use crate::version::ProjectError;

use super::core::ProjectApi;

impl ProjectApi {
    // ---- Projects & members -------------------------------------------------

    pub async fn create_project(
        &self,
        req: proto::CreateProjectRequest,
    ) -> Result<proto::Project, ProjectError> {
        self.finish(self.client().create_project(req)).await
    }

    pub async fn get_project(
        &self,
        project_id: impl Into<String>,
    ) -> Result<proto::ProjectView, ProjectError> {
        self.finish(self.client().get_project(proto::GetProjectRequest {
            project_id: project_id.into(),
        }))
        .await
    }

    pub async fn list_projects(
        &self,
        req: proto::ListProjectsRequest,
    ) -> Result<proto::ListProjectsResponse, ProjectError> {
        self.finish(self.client().list_projects(req)).await
    }

    pub async fn update_project(
        &self,
        req: proto::UpdateProjectRequest,
    ) -> Result<proto::Project, ProjectError> {
        self.finish(self.client().update_project(req)).await
    }

    pub async fn archive_project(
        &self,
        req: proto::ArchiveProjectRequest,
    ) -> Result<proto::Project, ProjectError> {
        self.finish(self.client().archive_project(req)).await
    }

    pub async fn unarchive_project(
        &self,
        req: proto::UnarchiveProjectRequest,
    ) -> Result<proto::Project, ProjectError> {
        self.finish(self.client().unarchive_project(req)).await
    }

    pub async fn delete_project(
        &self,
        req: proto::DeleteProjectRequest,
    ) -> Result<proto::DeleteProjectResponse, ProjectError> {
        self.finish(self.client().delete_project(req)).await
    }

    pub async fn join_project(
        &self,
        project_id: impl Into<String>,
        client_request_id: impl Into<String>,
    ) -> Result<proto::ProjectMember, ProjectError> {
        self.finish(self.client().join_project(proto::JoinProjectRequest {
            project_id: project_id.into(),
            client_request_id: client_request_id.into(),
        }))
        .await
    }

    pub async fn list_project_members(
        &self,
        project_id: impl Into<String>,
    ) -> Result<proto::ListProjectMembersResponse, ProjectError> {
        self.finish(
            self.client()
                .list_project_members(proto::ListProjectMembersRequest {
                    project_id: project_id.into(),
                }),
        )
        .await
    }

    pub async fn set_project_member(
        &self,
        req: proto::SetProjectMemberRequest,
    ) -> Result<proto::ProjectMember, ProjectError> {
        self.finish(self.client().set_project_member(req)).await
    }

    pub async fn remove_project_member(
        &self,
        req: proto::RemoveProjectMemberRequest,
    ) -> Result<proto::RemoveProjectMemberResponse, ProjectError> {
        self.finish(self.client().remove_project_member(req)).await
    }

    // ---- Sections & labels --------------------------------------------------

    pub async fn create_section(
        &self,
        req: proto::CreateSectionRequest,
    ) -> Result<proto::ProjectSection, ProjectError> {
        self.finish(self.client().create_section(req)).await
    }

    pub async fn update_section(
        &self,
        req: proto::UpdateSectionRequest,
    ) -> Result<proto::ProjectSection, ProjectError> {
        self.finish(self.client().update_section(req)).await
    }

    pub async fn move_section(
        &self,
        req: proto::MoveSectionRequest,
    ) -> Result<proto::ProjectSection, ProjectError> {
        self.finish(self.client().move_section(req)).await
    }

    pub async fn delete_section(
        &self,
        req: proto::DeleteSectionRequest,
    ) -> Result<proto::DeleteSectionResponse, ProjectError> {
        self.finish(self.client().delete_section(req)).await
    }

    pub async fn create_label(
        &self,
        req: proto::CreateLabelRequest,
    ) -> Result<proto::Label, ProjectError> {
        self.finish(self.client().create_label(req)).await
    }

    pub async fn update_label(
        &self,
        req: proto::UpdateLabelRequest,
    ) -> Result<proto::Label, ProjectError> {
        self.finish(self.client().update_label(req)).await
    }

    pub async fn delete_label(
        &self,
        req: proto::DeleteLabelRequest,
    ) -> Result<proto::DeleteLabelResponse, ProjectError> {
        self.finish(self.client().delete_label(req)).await
    }

    // ---- Tasks --------------------------------------------------------------

    pub async fn create_task(
        &self,
        req: proto::CreateTaskRequest,
    ) -> Result<proto::Task, ProjectError> {
        self.finish(self.client().create_task(req)).await
    }

    pub async fn get_task(
        &self,
        task_id: impl Into<String>,
    ) -> Result<proto::TaskDetail, ProjectError> {
        self.finish(self.client().get_task(proto::GetTaskRequest {
            task_id: task_id.into(),
        }))
        .await
    }

    pub async fn list_tasks(
        &self,
        req: proto::ListTasksRequest,
    ) -> Result<proto::ListTasksResponse, ProjectError> {
        self.finish(self.client().list_tasks(req)).await
    }

    pub async fn list_my_tasks(
        &self,
        req: proto::ListMyTasksRequest,
    ) -> Result<proto::ListMyTasksResponse, ProjectError> {
        self.finish(self.client().list_my_tasks(req)).await
    }

    pub async fn update_task(
        &self,
        req: proto::UpdateTaskRequest,
    ) -> Result<proto::Task, ProjectError> {
        self.finish(self.client().update_task(req)).await
    }

    pub async fn move_task(
        &self,
        req: proto::MoveTaskRequest,
    ) -> Result<proto::Task, ProjectError> {
        self.finish(self.client().move_task(req)).await
    }

    pub async fn delete_task(
        &self,
        req: proto::DeleteTaskRequest,
    ) -> Result<proto::DeleteTaskResponse, ProjectError> {
        self.finish(self.client().delete_task(req)).await
    }

    pub async fn toggle_task_watch(
        &self,
        req: proto::ToggleTaskWatchRequest,
    ) -> Result<proto::TaskWatchState, ProjectError> {
        self.finish(self.client().toggle_task_watch(req)).await
    }

    pub async fn add_checklist_item(
        &self,
        req: proto::AddChecklistItemRequest,
    ) -> Result<proto::ChecklistItem, ProjectError> {
        self.finish(self.client().add_checklist_item(req)).await
    }

    pub async fn update_checklist_item(
        &self,
        req: proto::UpdateChecklistItemRequest,
    ) -> Result<proto::ChecklistItem, ProjectError> {
        self.finish(self.client().update_checklist_item(req)).await
    }

    pub async fn delete_checklist_item(
        &self,
        req: proto::DeleteChecklistItemRequest,
    ) -> Result<proto::DeleteChecklistItemResponse, ProjectError> {
        self.finish(self.client().delete_checklist_item(req)).await
    }

    // ---- Comments, links, attachments --------------------------------------

    pub async fn list_task_comments(
        &self,
        req: proto::ListTaskCommentsRequest,
    ) -> Result<proto::ListTaskCommentsResponse, ProjectError> {
        self.finish(self.client().list_task_comments(req)).await
    }

    pub async fn create_task_comment(
        &self,
        req: proto::CreateTaskCommentRequest,
    ) -> Result<proto::TaskComment, ProjectError> {
        self.finish(self.client().create_task_comment(req)).await
    }

    pub async fn update_task_comment(
        &self,
        req: proto::UpdateTaskCommentRequest,
    ) -> Result<proto::TaskComment, ProjectError> {
        self.finish(self.client().update_task_comment(req)).await
    }

    pub async fn delete_task_comment(
        &self,
        req: proto::DeleteTaskCommentRequest,
    ) -> Result<proto::TaskComment, ProjectError> {
        self.finish(self.client().delete_task_comment(req)).await
    }

    pub async fn bind_task_attachment(
        &self,
        req: proto::BindTaskAttachmentRequest,
    ) -> Result<proto::TaskAttachment, ProjectError> {
        self.finish(self.client().bind_task_attachment(req)).await
    }

    pub async fn unbind_task_attachment(
        &self,
        req: proto::UnbindTaskAttachmentRequest,
    ) -> Result<proto::UnbindTaskAttachmentResponse, ProjectError> {
        self.finish(self.client().unbind_task_attachment(req)).await
    }

    pub async fn add_task_link(
        &self,
        req: proto::AddTaskLinkRequest,
    ) -> Result<proto::TaskLink, ProjectError> {
        self.finish(self.client().add_task_link(req)).await
    }

    pub async fn remove_task_link(
        &self,
        req: proto::RemoveTaskLinkRequest,
    ) -> Result<proto::RemoveTaskLinkResponse, ProjectError> {
        self.finish(self.client().remove_task_link(req)).await
    }

    // ---- Chat-native, sync, notifications, search ---------------------------

    pub async fn create_task_from_message(
        &self,
        req: proto::CreateTaskFromMessageRequest,
    ) -> Result<proto::Task, ProjectError> {
        self.finish(self.client().create_task_from_message(req))
            .await
    }

    pub async fn resolve_task_refs(
        &self,
        task_ids: Vec<String>,
    ) -> Result<proto::ResolveTaskRefsResponse, ProjectError> {
        self.finish(
            self.client()
                .resolve_task_refs(proto::ResolveTaskRefsRequest { task_ids }),
        )
        .await
    }

    pub async fn sync_project(
        &self,
        req: proto::SyncProjectRequest,
    ) -> Result<proto::SyncProjectResponse, ProjectError> {
        self.finish(self.client().sync_project(req)).await
    }

    pub async fn list_notifications(
        &self,
        req: proto::ListNotificationsRequest,
    ) -> Result<proto::ListNotificationsResponse, ProjectError> {
        self.finish(self.client().list_notifications(req)).await
    }

    pub async fn mark_notifications_read(
        &self,
        req: proto::MarkNotificationsReadRequest,
    ) -> Result<proto::NotificationsSummary, ProjectError> {
        self.finish(self.client().mark_notifications_read(req))
            .await
    }

    /// `SearchService.SearchTasks` (outside `ProjectService`, PM search).
    pub async fn search_tasks(
        &self,
        req: proto::SearchTasksRequest,
    ) -> Result<proto::SearchTasksResponse, ProjectError> {
        self.finish(self.rpc.search().search_tasks(req)).await
    }

    // ---- Paginated helpers ---------------------------------------------------

    /// Drain `ListProjects` pages until the server returns an empty cursor.
    pub async fn list_all_projects(
        &self,
        workspace_id: &str,
        include_archived: bool,
    ) -> Result<Vec<proto::Project>, ProjectError> {
        let mut out = Vec::new();
        let mut cursor = String::new();
        let mut seen = std::collections::HashSet::new();
        loop {
            let page = self
                .list_projects(proto::ListProjectsRequest {
                    workspace_id: workspace_id.to_string(),
                    include_archived,
                    cursor: cursor.clone(),
                    limit: 100,
                })
                .await?;
            out.extend(page.projects);
            if page.next_cursor.is_empty() {
                break;
            }
            if !seen.insert(page.next_cursor.clone()) {
                return Err(ProjectError::from_reason(
                    "invalid_cursor",
                    "repeated pagination cursor",
                ));
            }
            cursor = page.next_cursor;
        }
        Ok(out)
    }

    /// Drain `ListTasks` pages until the server returns an empty cursor.
    pub async fn fetch_all_tasks(
        &self,
        req: proto::ListTasksRequest,
    ) -> Result<Vec<proto::Task>, ProjectError> {
        let mut out = Vec::new();
        let mut cursor = String::new();
        let mut seen = std::collections::HashSet::new();
        loop {
            let mut page_req = req.clone();
            page_req.cursor = cursor.clone();
            page_req.limit = 200;
            let page = self.list_tasks(page_req).await?;
            out.extend(page.tasks);
            if page.next_cursor.is_empty() {
                break;
            }
            if !seen.insert(page.next_cursor.clone()) {
                return Err(ProjectError::from_reason(
                    "invalid_cursor",
                    "repeated pagination cursor",
                ));
            }
            cursor = page.next_cursor;
        }
        Ok(out)
    }

    /// Drain `ListMyTasks` pages until the server returns an empty cursor.
    pub async fn fetch_all_my_tasks(
        &self,
        workspace_id: &str,
        status: i32,
    ) -> Result<Vec<proto::Task>, ProjectError> {
        let mut out = Vec::new();
        let mut cursor = String::new();
        let mut seen = std::collections::HashSet::new();
        loop {
            let page = self
                .list_my_tasks(proto::ListMyTasksRequest {
                    workspace_id: workspace_id.to_string(),
                    status,
                    cursor: cursor.clone(),
                    limit: 200,
                })
                .await?;
            out.extend(page.tasks);
            if page.next_cursor.is_empty() {
                break;
            }
            if !seen.insert(page.next_cursor.clone()) {
                return Err(ProjectError::from_reason(
                    "invalid_cursor",
                    "repeated pagination cursor",
                ));
            }
            cursor = page.next_cursor;
        }
        Ok(out)
    }

    /// Drain `SyncProject` pages while `has_more` is true. A non-advancing
    /// cursor is surfaced as an error rather than looping or silently
    /// truncating events.
    pub async fn sync_project_all(
        &self,
        project_id: &str,
        after_seq: i64,
    ) -> Result<proto::SyncProjectResponse, ProjectError> {
        let mut events = Vec::new();
        let mut cursor = after_seq;
        loop {
            let mut resp = self
                .sync_project(proto::SyncProjectRequest {
                    project_id: project_id.to_string(),
                    after_seq: cursor,
                    limit: 200,
                })
                .await?;
            if resp.full_snapshot {
                return Ok(resp);
            }
            events.append(&mut resp.events);
            if !resp.has_more {
                resp.events = events;
                return Ok(resp);
            }
            if resp.next_seq <= cursor {
                return Err(ProjectError::from_reason(
                    "invalid_cursor",
                    "sync cursor did not advance",
                ));
            }
            cursor = resp.next_seq;
        }
    }
}

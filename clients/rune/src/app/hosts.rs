//! Host trait implementations that let feature controllers drive AppState.

use super::*;

pub(super) fn project_timeout_error() -> ProjectError {
    let mut error = ProjectError::from_reason("deadline_exceeded", "Project request timed out");
    error.retryable = true;
    error.action = Some("retry".into());
    error
}

pub(super) fn project_command_project_id(
    projects: &ProjectsState,
    command: &ProjectsCommand,
) -> Option<String> {
    use ProjectsCommand as Cmd;
    match command {
        Cmd::LoadProject { project_id }
        | Cmd::LoadTasks { project_id, .. }
        | Cmd::SyncProject { project_id, .. }
        | Cmd::CreateTask { project_id, .. }
        | Cmd::SearchTasks { project_id, .. }
        | Cmd::ArchiveProject { project_id, .. }
        | Cmd::DeleteProject { project_id, .. }
        | Cmd::UpdateProject { project_id, .. }
        | Cmd::RemoveProjectMember { project_id, .. } => {
            (!project_id.is_empty()).then(|| project_id.clone())
        }
        Cmd::LoadDetail { task_id }
        | Cmd::LoadComments { task_id, .. }
        | Cmd::CreateComment { task_id, .. } => projects
            .workspace
            .as_ref()
            .and_then(|ws| ws.task(task_id))
            .map(|task| task.project_id.clone())
            .filter(|id| !id.is_empty())
            .or_else(|| projects.active_project_id().map(str::to_owned)),
        _ => None,
    }
}

pub(super) fn project_command_task_id(command: &ProjectsCommand) -> Option<String> {
    use ProjectsCommand as Cmd;
    match command {
        Cmd::LoadDetail { task_id }
        | Cmd::LoadComments { task_id, .. }
        | Cmd::CreateComment { task_id, .. }
        | Cmd::MoveTask { task_id, .. }
        | Cmd::UpdateTask { task_id, .. }
        | Cmd::DeleteTask { task_id, .. }
        | Cmd::ToggleWatch { task_id, .. }
        | Cmd::AddChecklistItem { task_id, .. } => Some(task_id.clone()),
        _ => None,
    }
}

/// Background first-load for projects: list + active project workspace +
pub(super) async fn load_projects_boot(api: &ProjectApi, workspace_id: &str) -> ProjectsBootData {
    let (list, my_tasks, notifications) = tokio::join!(
        api.list_all_projects(workspace_id, false),
        api.fetch_all_my_tasks(workspace_id, proto::TaskStatusFilter::Open as i32),
        api.list_notifications(proto::ListNotificationsRequest {
            workspace_id: workspace_id.to_string(),
            unread_only: false,
            cursor: String::new(),
            limit: 25,
        }),
    );
    let notifications = notifications.map(|page| (page.notifications, page.unread_count));
    let mut active = None;
    let mut active_error = None;
    if let Ok(projects) = &list {
        if let Some(project) = projects.first() {
            match api.get_project(project.id.clone()).await {
                Ok(view) => match api
                    .fetch_all_tasks(proto::ListTasksRequest {
                        project_id: project.id.clone(),
                        status: proto::TaskStatusFilter::All as i32,
                        ..Default::default()
                    })
                    .await
                {
                    Ok(tasks) => {
                        let members = match api.list_project_members(project.id.clone()).await {
                            Ok(resp) => resp.members,
                            Err(err) => {
                                active_error.get_or_insert(err);
                                Vec::new()
                            }
                        };
                        active = Some((view, members, tasks));
                    }
                    Err(err) => {
                        active_error.get_or_insert(err);
                    }
                },
                Err(err) => {
                    active_error.get_or_insert(err);
                }
            }
        }
    }
    ProjectsBootData {
        workspace_id: workspace_id.to_owned(),
        list,
        my_tasks,
        notifications,
        active,
        active_error,
    }
}

/// Merge settings loaded off-thread into the live controller state while
/// preserving any field the user changed while the boot RPCs were in flight.
pub(super) fn merge_settings_state(
    live: &chat_settings::SettingsState,
    baseline: Option<&chat_settings::SettingsState>,
    boot: chat_settings::SettingsState,
) -> chat_settings::SettingsState {
    let mut merged = boot;
    if let Some(base) = baseline {
        macro_rules! keep_local_if_changed {
            ($field:ident) => {
                if live.$field != base.$field {
                    merged.$field = live.$field.clone();
                }
            };
        }
        keep_local_if_changed!(runtime);
        keep_local_if_changed!(appearance);
        keep_local_if_changed!(push);
        keep_local_if_changed!(payloads);
        keep_local_if_changed!(profile);
        keep_local_if_changed!(workspaces);
        keep_local_if_changed!(active_workspace_id);
        keep_local_if_changed!(workspace_draft);
        keep_local_if_changed!(security);
        keep_local_if_changed!(sessions);
        keep_local_if_changed!(preferences_version);
        keep_local_if_changed!(preferences_dirty);
        keep_local_if_changed!(pending_request_id);
        keep_local_if_changed!(selected_section);
        keep_local_if_changed!(search_query);
        keep_local_if_changed!(status);
        keep_local_if_changed!(system_dark);
    }
    merged.loading = false;
    merged
}

/// Merge boot-loaded server data into the authoritative live messaging state.
/// Local drafts, composer text, selected room and queued effects survive boot
/// and retries; server fields only fill what the live state did not hold.
pub(super) fn merge_messaging_state(live: &mut MessagingState, mut boot: MessagingState) {
    if live.store.room_count() == 0 {
        live.store = std::mem::replace(&mut boot.store, chat_core::store::ChatStore::new());
    } else {
        // Preserve live room histories/edits and fill rooms/history that
        // arrived from bootstrap for the first time.
        for room in boot.store.rooms() {
            if live.store.room(&room.id).is_none() {
                live.store.upsert_room(room.clone());
                let messages: Vec<proto::Message> =
                    boot.store.messages(&room.id).into_iter().cloned().collect();
                if !messages.is_empty() {
                    live.store.set_history(&room.id, messages);
                }
            }
        }
        if live.store.me.is_none() {
            if let Some(me) = boot.store.me.clone() {
                live.store.set_me(me);
            }
        }
    }
    if live.workspaces.is_empty() {
        live.workspaces = boot.workspaces;
        if live.active_workspace_id.is_none() {
            live.active_workspace_id = boot.active_workspace_id;
        }
    } else if live.active_workspace_id.is_none() {
        live.active_workspace_id = boot.active_workspace_id;
    }
    live.rooms_loaded |= boot.rooms_loaded;
    live.users.extend(boot.users);
    if live.room_members.is_empty() {
        live.room_members = boot.room_members;
    } else {
        for (room_id, members) in boot.room_members {
            live.room_members
                .entry(room_id)
                .or_default()
                .extend(members);
        }
    }
    if live.history.is_empty() {
        live.history = boot.history;
    }
    if live.selected_room_id.is_none() {
        live.selected_room_id = boot.selected_room_id;
    }
    if live.composer.text.is_empty() {
        live.composer = boot.composer;
    }
    if live.edit_text.text.is_empty() {
        live.edit_text = boot.edit_text;
    }
    if live.edit_target.is_none() {
        live.edit_target = boot.edit_target;
    }
    if live.reply_to.is_none() {
        live.reply_to = boot.reply_to;
    }
    for (target, draft) in boot.drafts {
        live.drafts.entry(target).or_insert(draft);
    }
    if live.uploads.is_empty() {
        live.uploads = boot.uploads;
    }
    live.attachment_urls.extend(boot.attachment_urls);
    live.connection = boot.connection;
    live.last_error = boot.last_error;
    if live.notice.is_none() {
        live.notice = boot.notice;
    }
    live.now_ms = live.now_ms.max(boot.now_ms);
    if live.local_typing.is_none() {
        live.local_typing = boot.local_typing;
    }
    if !live.show_create_room {
        live.show_create_room = boot.show_create_room;
        live.create_kind = boot.create_kind;
        if live.create_name.text.is_empty() {
            live.create_name = boot.create_name;
        }
        if live.create_members.text.is_empty() {
            live.create_members = boot.create_members;
        }
    }
}

/// Host trait wiring for the auth/security view.
impl AuthHost for AppState {
    fn auth(&self) -> &AuthController {
        &self.auth
    }

    fn auth_mut(&mut self) -> &mut AuthController {
        &mut self.auth
    }

    fn auth_tokens(&self, system_dark: bool) -> ChatTokens {
        self.tokens(system_dark)
    }
}

impl MessagingHost for AppState {
    fn messaging(&self) -> &MessagingState {
        &self.messaging
    }

    fn messaging_mut(&mut self) -> &mut MessagingState {
        &mut self.messaging
    }
}

impl SearchHost for AppState {
    fn search(&self) -> &SearchState {
        &self.search
    }

    fn search_mut(&mut self) -> &mut SearchState {
        &mut self.search
    }

    fn search_tokens(&self, system_dark: bool) -> ChatTokens {
        self.tokens(system_dark)
    }
}

impl ProjectsHost for AppState {
    fn projects(&self) -> &ProjectsState {
        &self.projects
    }

    fn projects_mut(&mut self) -> &mut ProjectsState {
        &mut self.projects
    }
}

impl ForumHost for AppState {
    fn forum(&self) -> &ForumState {
        &self.forum_docs.forum
    }

    fn forum_mut(&mut self) -> &mut ForumState {
        &mut self.forum_docs.forum
    }
}

impl DocumentHost for AppState {
    fn document(&self) -> &DocumentState {
        &self.forum_docs.documents.document
    }

    fn document_mut(&mut self) -> &mut DocumentState {
        &mut self.forum_docs.documents.document
    }

    fn document_tree(&self) -> &chat_forum_docs::DocumentTree {
        &self.forum_docs.documents.tree
    }

    fn document_tree_mut(&mut self) -> &mut chat_forum_docs::DocumentTree {
        &mut self.forum_docs.documents.tree
    }
}

impl ForumDocsTabHost for AppState {
    fn forum_docs_tab(&self) -> ForumDocsTab {
        self.forum_docs.tab
    }

    fn set_forum_docs_tab(&mut self, tab: ForumDocsTab) {
        self.forum_docs.select_tab(tab);
    }
}

impl SettingsHost for AppState {
    fn settings(&self) -> &chat_settings::SettingsState {
        self.settings.state()
    }

    fn settings_mut(&mut self) -> &mut chat_settings::SettingsState {
        self.settings.state_mut()
    }

    fn apply(&mut self, action: SettingsAction) {
        let _ = self.settings.dispatch(action);
    }
}

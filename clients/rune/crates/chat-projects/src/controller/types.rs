use std::collections::HashMap;

use chat_core::proto::{
    Project, ProjectEvent, ProjectMember, ProjectView, SyncProjectResponse, Task, TaskComment,
    TaskDetail, UserEvent,
};
use chat_core::realtime::RealtimeEvent;
use rune::TextEdit;

use crate::events::ProjectEventSequencer;
use crate::ordering::OrderedTaskMove;
use crate::permissions::{CallerPermissions, WorkspaceRole};
use crate::selectors::{StatusFilter, TaskFilter};
use crate::version::{OutboxEntry, ProjectError};

pub use crate::selectors::ProjectViewKind;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProjectsRoute {
    Home,
    MyTasks,
    Project(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Overlay {
    #[default]
    None,
    NewProject,
    NewTask,
    Settings,
    Members,
    DeleteProject,
    Notifications,
}

#[derive(Debug, Clone, Default)]
pub struct ProjectsDrafts {
    pub project_search: TextEdit,
    pub task_search: TextEdit,
    pub new_project_name: TextEdit,
    pub new_project_key: TextEdit,
    pub new_project_description: TextEdit,
    pub new_task_title: TextEdit,
    pub new_task_description: TextEdit,
    pub new_task_due: TextEdit,
    pub new_comment: TextEdit,
    pub new_checklist_item: TextEdit,
    pub delete_confirm_key: TextEdit,
    pub new_task_section: Option<String>,
    /// Optional assignee chosen in the new-task dialog; `None` = unassigned.
    pub new_task_assignee: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ConflictNotice {
    pub message: String,
    pub error: ProjectError,
    pub task_id: Option<String>,
    pub can_reload: bool,
}

#[derive(Debug, Clone)]
pub struct ProjectWorkspace {
    pub view: ProjectView,
    pub tasks: Vec<Task>,
    pub members: Vec<ProjectMember>,
    pub detail: Option<TaskDetail>,
    pub comments: Vec<TaskComment>,
    pub comments_cursor: Option<String>,
    pub sequencer: ProjectEventSequencer,
    pub permissions: CallerPermissions,
    pub view_kind: ProjectViewKind,
    pub filter: TaskFilter,
    pub sort: i32,
    pub selected_task_id: Option<String>,
    pub loading: bool,
    pub tasks_loading: bool,
    pub detail_loading: bool,
    pub comments_loading: bool,
    pub error: Option<ProjectError>,
    pub conflict: Option<ConflictNotice>,
    pub outbox: Vec<OutboxEntry>,
    pub needs_sync: bool,
    /// Per-task pre-operation snapshots keyed by task id (never whole board).
    pub move_snapshots: HashMap<String, Task>,
    pub viewer_id: Option<String>,
    pub workspace_role: WorkspaceRole,
}
#[derive(Debug)]
pub enum ProjectsAction {
    Navigate(ProjectsRoute),
    OpenProject(String),
    OpenTask {
        project_id: String,
        task_id: String,
    },
    CloseProject,
    ApplyTaskSearch,
    ToggleChecklistItem(String),
    AddChecklistItem,
    SetMobileColumn(usize),
    ArchiveProject(bool),
    DeleteProject,
    LeaveProject,
    SetPalette(chat_ui::Palette),
    SetThemeDark(bool),
    SetThemeMode(chat_ui::ThemeMode),
    SetIncludeArchived(bool),
    SetProjectView(ProjectViewKind),
    SetFilter(TaskFilter),
    SetSort(i32),
    SelectTask(Option<String>),
    OpenOverlay(Overlay),
    CloseOverlay,
    SetAnnouncement(String),
    SubmitNewProject,
    SubmitNewTask,
    SubmitComment,
    Refresh,
    PageMobileColumn(i32),
    SetNewTaskSection(String),
    SetMyTasksStatus(StatusFilter),
    ToggleWatch,
    DeleteSelectedTask,
    CreateSection {
        name: String,
        kind: i32,
    },
    DeleteLabel(String),
    MoveSection {
        section_id: String,
        base_version: i64,
        after_section_id: Option<String>,
    },
    MarkAllNotificationsRead,
    DismissNotice,
    ClearError,
    ClearConflict,
    RequestReloadLatest,
    ApplyProjects(Vec<Project>),
    ApplyProjectView {
        view: Box<ProjectView>,
        members: Vec<ProjectMember>,
        tasks: Vec<Task>,
    },
    ApplyTasks(Vec<Task>),
    AppendTasks(Vec<Task>),
    ApplyDetail {
        detail: Box<TaskDetail>,
        comments: Vec<TaskComment>,
    },
    AppendComments {
        comments: Vec<TaskComment>,
        next_cursor: String,
    },
    ApplyMembers(Vec<ProjectMember>),
    ApplyNotifications {
        notifications: Vec<chat_core::proto::Notification>,
        unread_count: u32,
    },
    ApplyMyTasks(Vec<Task>),
    ApplyEvent(Box<ProjectEvent>),
    ApplySync(Box<SyncProjectResponse>),
    ApplyRealtimeEvent(Box<RealtimeEvent>),
    ApplyUserEvent(Box<UserEvent>),
    OptimisticMove(OrderedTaskMove),
    RejectMove {
        task_id: String,
        request_id: String,
        error: ProjectError,
    },
    AckMove {
        task_id: String,
        request_id: String,
        task: Box<Task>,
    },
    AckCreateProject {
        request_id: String,
    },
    RejectCreateProject {
        request_id: String,
        error: ProjectError,
    },
    AckCreateTask {
        request_id: String,
        task_id: String,
    },
    RejectCreateTask {
        request_id: String,
        error: ProjectError,
    },
    UpdateTaskLocal(Box<Task>),
    DeleteTaskLocal(String),
    CompleteOutbox {
        key: String,
    },
    FailOutbox {
        key: String,
        error: ProjectError,
    },
    SetOutbox(Vec<OutboxEntry>),
    SetPermissions(CallerPermissions),
    SetProjectsError(Option<ProjectError>),
    SetLoading {
        projects: bool,
        project: bool,
        tasks: bool,
        detail: bool,
    },
}

/// Effects emitted by pure controller actions; the integration layer drains
/// these via `ProjectsState::drain_commands()` and executes them against
/// `ProjectApi` (or its own RPC loop).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProjectsCommand {
    LoadProjects {
        workspace_id: String,
        include_archived: bool,
    },
    LoadProject {
        project_id: String,
    },
    LoadTasks {
        project_id: String,
        filter: TaskFilter,
        sort: i32,
    },
    LoadMyTasks {
        workspace_id: String,
        status: StatusFilter,
    },
    LoadDetail {
        task_id: String,
    },
    LoadComments {
        task_id: String,
        cursor: String,
    },
    LoadNotifications {
        workspace_id: String,
    },
    SyncProject {
        project_id: String,
        after_seq: i64,
    },
    CreateProject {
        client_request_id: String,
        workspace_id: String,
        name: String,
        key: String,
        description_markdown: String,
        visibility: i32,
    },
    CreateTask {
        client_request_id: String,
        client_task_id: String,
        project_id: String,
        section_id: String,
        title: String,
        description_markdown: String,
        assignee_id: String,
        priority: i32,
        due_date: String,
        label_ids: Vec<String>,
    },
    MoveTask {
        task_id: String,
        base_version: i64,
        client_request_id: String,
        target_section_id: String,
        after_task_id: String,
    },
    UpdateTask {
        task_id: String,
        base_version: i64,
        client_request_id: String,
        title: Option<String>,
        description_markdown: Option<String>,
        assignee_id: Option<String>,
        clear_assignee: bool,
        priority: Option<i32>,
        due_date: Option<String>,
        clear_due_date: bool,
        label_ids: Vec<String>,
        clear_labels: bool,
    },
    DeleteTask {
        task_id: String,
        base_version: i64,
        client_request_id: String,
    },
    CreateComment {
        task_id: String,
        body_markdown: String,
        client_comment_id: String,
        client_request_id: String,
    },
    DeleteComment {
        comment_id: String,
        base_version: i64,
        client_request_id: String,
    },
    ToggleWatch {
        task_id: String,
        watching: bool,
        client_request_id: String,
    },
    MoveSection {
        section_id: String,
        base_version: i64,
        client_request_id: String,
        after_section_id: String,
    },
    CreateSection {
        client_request_id: String,
        project_id: String,
        name: String,
        kind: i32,
        after_section_id: String,
    },
    DeleteLabel {
        label_id: String,
        client_request_id: String,
    },
    MarkNotificationsRead {
        ids: Vec<String>,
        all: bool,
        client_request_id: String,
    },
    SearchTasks {
        query: String,
        workspace_id: String,
        project_id: String,
    },
    AddChecklistItem {
        task_id: String,
        text: String,
        client_request_id: String,
    },
    UpdateChecklistItem {
        item_id: String,
        base_version: i64,
        done: Option<bool>,
        text: Option<String>,
        client_request_id: String,
    },
    ArchiveProject {
        project_id: String,
        base_version: i64,
        archive: bool,
        client_request_id: String,
    },
    DeleteProject {
        project_id: String,
        base_version: i64,
        confirm_key: String,
        client_request_id: String,
    },
    UpdateProject {
        project_id: String,
        base_version: i64,
        client_request_id: String,
        name: Option<String>,
        visibility: Option<i32>,
    },
    RemoveProjectMember {
        project_id: String,
        user_id: String,
        client_request_id: String,
    },
}

/// Pure PM state snapshot.
pub struct ProjectsState {
    pub workspace_id: String,
    pub viewer_id: Option<String>,
    pub workspace_role: WorkspaceRole,
    pub today: String,
    pub now_ms: i64,
    pub route: ProjectsRoute,
    pub projects: Vec<Project>,
    pub include_archived: bool,
    pub projects_loading: bool,
    pub projects_error: Option<ProjectError>,
    pub my_tasks: Vec<Task>,
    pub my_tasks_status: StatusFilter,
    pub notifications: Vec<chat_core::proto::Notification>,
    pub unread_notifications: u32,
    pub workspace: Option<ProjectWorkspace>,
    pub overlay: Overlay,
    pub drafts: ProjectsDrafts,
    pub announcement: Option<String>,
    pub offline: bool,
    /// Mobile board pager: index of the single visible column.
    pub mobile_column: usize,
    /// Effects queued by actions, drained by the integration layer.
    pub pending_commands: Vec<ProjectsCommand>,
    /// Appearance used by `view` (integration may mirror the shell theme).
    pub palette: chat_ui::Palette,
    pub theme_dark: bool,
    pub theme_mode: chat_ui::ThemeMode,
    pub tz_offset_minutes: i32,
    /// Pending create idempotency keys held until ack/reject (H17).
    pub pending_project_create: Option<String>,
    pub pending_task_create: Option<(String, String)>,
    /// Monotonic selection/route epoch used to reject stale async results.
    pub selection_epoch: u64,
}

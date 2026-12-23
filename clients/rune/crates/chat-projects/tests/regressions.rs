use chat_core::proto::{
    Label, Project, ProjectEvent, ProjectEventType, ProjectMember, ProjectSection, ProjectSnapshot,
    ProjectStatus, ProjectView, ProjectVisibility, SectionKind, SyncProjectResponse, Task,
    TaskPriority, project_event,
};
use chat_core::{CoreError, ErrorInfo};
use chat_projects::api::filter_to_list_tasks_at;
use chat_projects::controller::{ProjectWorkspace, ProjectsAction, ProjectsCommand, ProjectsState};
use chat_projects::events::{
    ProjectEventSequencer, apply_project_event_to_tasks, apply_project_event_to_view,
    apply_project_snapshot,
};
use chat_projects::ordering::OrderedTaskMove;
use chat_projects::permissions::{
    ProjectAccessContext, ProjectRole, WorkspaceRole, can_delete_comment, permissions_for,
};
use chat_projects::selectors::{AssigneeFilter, DueWindow, StatusFilter, TaskFilter};
use chat_projects::version::{OutboxEntry, OutboxPayload, ProjectError, enqueue_outbox};
use chat_projects::view::data_can_delete_comment;
use tonic::Code;

#[path = "regressions/drafts.rs"]
mod drafts;
#[path = "regressions/errors.rs"]
mod errors;
#[path = "regressions/filters.rs"]
mod filters;
#[path = "regressions/outbox.rs"]
mod outbox;
#[path = "regressions/rbac.rs"]
mod rbac;
#[path = "regressions/support.rs"]
mod support;
#[path = "regressions/sync.rs"]
mod sync;

use support::*;

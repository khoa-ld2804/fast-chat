//! Fast Chat native project management (PM v1) domain.
//!
//! Layers:
//! - [`rank`] fractional base-62 ordering + deterministic rebalance,
//! - [`permissions`] project RBAC (workspace role + project role + visibility),
//! - [`validation`] hard limits / validators mirroring docs/13 §3,
//! - [`ordering`] task/section move planning, optimistic apply, invariants,
//! - [`selectors`] filters, sorts, board columns, list groups, due labels,
//! - [`events`] per-project `seq` sequencer + realtime reducers,
//! - [`version`] error taxonomy, version reconciliation, optimistic outbox,
//! - [`api`] all 42 `ProjectService` RPCs + `SearchTasks` via `ChatRpc`,
//! - [`controller`] pure `ProjectsState` / `ProjectsAction` / commands,
//! - [`view`] Rune views using `chat-ui` tokens and primitives.
//!
//! Proto truth (PM v1): there are no subtask/dependency/calendar/recurring-task
//! RPCs in `proto/chat/v1/chat.proto`; timeline is a due-date placeholder view
//! and fields listed as PM v2 in docs/13 are intentionally absent.

pub mod api;
pub mod controller;
pub mod date;
pub mod events;
#[cfg(test)]
mod invariants;
pub mod ordering;
pub mod permissions;
pub mod rank;
pub mod selectors;
pub mod validation;
pub mod version;
pub mod view;

pub use api::{PROJECT_SERVICE_RPCS, ProjectApi};
pub use api::{filter_to_list_tasks, filter_to_list_tasks_at};
pub use controller::{
    ConflictNotice, Overlay, ProjectViewKind, ProjectWorkspace, ProjectsAction, ProjectsCommand,
    ProjectsDrafts, ProjectsRoute, ProjectsState,
};
pub use events::{ProjectEventSequencer, SequencerIngest};
pub use ordering::{
    CompletionChange, MovePlan, MovePlanError, OrderedTaskMove, SectionDeleteCheck,
    SectionKindChange, apply_task_move, check_section_delete, check_section_kind_change,
    initial_section_ranks, plan_section_move, plan_task_move,
};
pub use permissions::{
    CallerPermissions, MembershipState, ProjectAccessContext, ProjectRole, WorkspaceRole,
    can_comment, can_delete_comment, can_delete_project, can_edit_task, can_manage_members,
    can_manage_project, can_mutate_comment, delete_confirmation_matches, permissions_for,
    validate_lead_retention,
};
pub use rank::{
    RankError, RankedItem, compare_rank, is_valid_rank, rank_after, rank_before, rank_between,
    rank_for_placement, ranks_are_ordered, rebalance_ranks,
};
pub use selectors::{
    AssigneeFilter, BoardColumn, DueState, DueWindow, ListGroup, NotificationItem,
    ProjectQueryState, StatusFilter, TaskFilter, TaskFilterContext, build_board_columns,
    build_list_groups, build_project_query, due_state, filter_my_tasks, filter_tasks,
    format_due_label, group_my_tasks_by_project, is_overdue, is_task_done, merge_comments,
    merge_tasks, parse_project_query, resolve_task_labels, sort_projects_for_home, sort_sections,
    sort_tasks,
};
pub use validation::{
    DEFAULT_SECTION_NAMES, is_valid_due_date, is_valid_project_key, normalize_project_key,
    validate_checklist_text, validate_comment_body, validate_comment_mention_handles,
    validate_due_date, validate_external_url, validate_label_name, validate_project_description,
    validate_project_key, validate_project_name, validate_section_name, validate_task_description,
    validate_task_title,
};
pub use version::{
    FailAction, OutboxEntry, OutboxPayload, ProjectError, VersionCheck, check_base_version,
    complete_outbox, enqueue_outbox, fail_outbox, mark_outbox_in_flight, new_client_request_id,
    project_error_code, reconcile_versioned,
};
pub use view::{ProjectsHost, view, view_with};

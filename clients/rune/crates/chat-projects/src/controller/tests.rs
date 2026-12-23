use super::*;

use crate::ordering::{MovePlanError, OrderedTaskMove};
use crate::permissions::WorkspaceRole;
use crate::selectors::TaskFilter;
use crate::version::{ProjectError, entity_key};
use chat_core::proto::{
    Project, ProjectSection, ProjectStatus, ProjectView, ProjectVisibility, SectionKind,
    SyncProjectResponse, Task, TaskPriority,
};

fn project(id: &str) -> Project {
    Project {
        id: id.into(),
        workspace_id: "w1".into(),
        key: "OPS".into(),
        name: "Ops".into(),
        visibility: ProjectVisibility::Workspace as i32,
        status: ProjectStatus::Active as i32,
        version: 1,
        caller_permissions: 1 | 2 | 4 | 8 | 16 | 64,
        open_task_count: 2,
        ..Default::default()
    }
}

fn section(id: &str, kind: SectionKind, rank: &str) -> ProjectSection {
    ProjectSection {
        id: id.into(),
        project_id: "p1".into(),
        name: id.into(),
        kind: kind as i32,
        rank: rank.into(),
        version: 1,
        ..Default::default()
    }
}

fn task(id: &str, section_id: &str, rank: &str) -> Task {
    Task {
        id: id.into(),
        project_id: "p1".into(),
        project_key: "OPS".into(),
        section_id: section_id.into(),
        title: format!("Task {id}"),
        rank: rank.into(),
        version: 1,
        priority: TaskPriority::Medium as i32,
        ..Default::default()
    }
}

fn state_with_project() -> ProjectsState {
    let mut state =
        ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Member).with_today("2026-12-21");
    let view = ProjectView {
        project: Some(project("p1")),
        caller_permissions: 1 | 2 | 4 | 8 | 16 | 64,
        sections: vec![
            section("s1", SectionKind::Todo, "A"),
            section("s2", SectionKind::InProgress, "B"),
            section("s3", SectionKind::Done, "C"),
        ],
        ..Default::default()
    };
    state.apply_action(ProjectsAction::ApplyProjects(vec![project("p1")]));
    state.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view),
        members: vec![],
        tasks: vec![
            task("t1", "s1", "A"),
            task("t2", "s1", "B"),
            task("t3", "s2", "A"),
        ],
    });
    state.apply_action(ProjectsAction::OpenProject("p1".into()));
    state
}

#[test]
fn optimistic_move_enqueues_outbox_and_acks() {
    let mut state = state_with_project();
    let mv = OrderedTaskMove {
        task_id: "t1".into(),
        target_section_id: "s2".into(),
        after_task_id: Some("t3".into()),
        base_version: 1,
    };
    let plan = state.optimistic_move_task(mv.clone()).unwrap();
    assert!(plan.section_changed);
    let ws = state.workspace().unwrap();
    let moved = ws.task("t1").unwrap();
    assert_eq!(moved.section_id, "s2");
    assert_eq!(moved.version, 2);
    assert!(moved.rank.as_str() > "A");
    assert_eq!(ws.outbox.len(), 1);
    let key = entity_key("task", "t1");
    let req = state.outbox_request_id(&key).unwrap();
    assert!(!req.is_empty());

    let mut acked = moved.clone();
    acked.version = 2;
    state.apply_action(ProjectsAction::AckMove {
        task_id: "t1".into(),
        request_id: req,
        task: Box::new(acked),
    });
    assert_eq!(state.outbox_len(), 0);
    assert!(state.workspace().unwrap().conflict.is_none());
}

#[test]
fn stale_move_is_rejected_and_conflict_rolls_back() {
    let mut state = state_with_project();
    let stale = OrderedTaskMove {
        task_id: "t1".into(),
        target_section_id: "s2".into(),
        after_task_id: None,
        base_version: 99,
    };
    assert_eq!(
        state.optimistic_move_task(stale),
        Err(MovePlanError::VersionConflict {
            current_revision: 1
        })
    );
    // Force a valid optimistic move then reject with version_conflict.
    let mv = OrderedTaskMove {
        task_id: "t1".into(),
        target_section_id: "s2".into(),
        after_task_id: None,
        base_version: 1,
    };
    state.optimistic_move_task(mv).unwrap();
    let key = entity_key("task", "t1");
    let req = state.outbox_request_id(&key).unwrap();
    state.reject_move(
        "t1",
        &req,
        ProjectError::from_reason("version_conflict", "stale"),
    );
    let ws = state.workspace().unwrap();
    assert_eq!(ws.task("t1").unwrap().section_id, "s1");
    assert_eq!(ws.task("t1").unwrap().version, 1);
    assert!(ws.outbox.is_empty());
    let conflict = ws.conflict.as_ref().unwrap();
    assert!(conflict.can_reload);
    assert!(ws.needs_sync);
}

#[test]
fn rbac_gates_can_edit_and_manage() {
    let mut state = state_with_project();
    assert!(state.can_edit() && state.can_manage());
    state.apply_action(ProjectsAction::SetPermissions(
        crate::permissions::CallerPermissions::from_bitmask(1, false),
    ));
    assert!(!state.can_edit());
    assert!(!state.can_manage());
}

#[test]
fn realtime_event_sequencing_gap_and_sync() {
    use chat_core::proto::{ProjectEvent, ProjectEventType, project_event};
    let mut state = state_with_project();
    let mk = |seq: i64, task_version: i64| ProjectEvent {
        version: 1,
        project_id: "p1".into(),
        seq,
        r#type: ProjectEventType::TaskUpdated as i32,
        sent_at_ms: 1,
        payload: Some(project_event::Payload::Task(Task {
            version: task_version,
            title: "Updated".into(),
            ..task("t1", "s1", "A")
        })),
    };
    // Initial activity_seq is 0 -> seq 1 applies.
    let out = state.ingest_event(mk(1, 2));
    assert_eq!(out.apply.len(), 1);
    assert_eq!(state.workspace().unwrap().task("t1").unwrap().version, 2);
    // Gap: seq 3 buffered, needs_sync true.
    let out = state.ingest_event(mk(3, 4));
    assert!(out.gap);
    assert!(state.workspace().unwrap().needs_sync);
    // Sync fills seq 2 -> applies 2 and buffered 3.
    let resp = SyncProjectResponse {
        events: vec![mk(2, 3)],
        next_seq: 3,
        has_more: false,
        full_snapshot: false,
        snapshot: None,
    };
    state.apply_action(ProjectsAction::ApplySync(Box::new(resp)));
    let ws = state.workspace().unwrap();
    assert!(!ws.needs_sync);
    assert_eq!(ws.task("t1").unwrap().version, 4);
    assert_eq!(ws.sequencer.seq(), 3);
}

#[test]
fn realtime_project_access_revoked_closes_workspace() {
    use chat_core::proto::{
        ProjectAccessChanged, ProjectAccessValue, UserEvent, UserEventType, user_event,
    };
    let mut state = state_with_project();
    let ev = UserEvent {
        version: 1,
        r#type: UserEventType::ProjectAccessChanged as i32,
        sent_at_ms: 1,
        payload: Some(user_event::Payload::ProjectAccessChanged(
            ProjectAccessChanged {
                project_id: "p1".into(),
                workspace_id: "w1".into(),
                access: ProjectAccessValue::Revoked as i32,
                reason: 0,
            },
        )),
    };
    state.apply_action(ProjectsAction::ApplyUserEvent(Box::new(ev)));
    assert!(state.workspace().is_none());
    assert!(state.projects.is_empty());
    assert_eq!(state.route, ProjectsRoute::Home);
}

#[test]
fn view_filters_board_and_due_overdue() {
    let mut state = state_with_project();
    {
        let ws = state.workspace.as_mut().unwrap();
        ws.tasks[0].due_date = "2026-12-20".into();
        ws.tasks[1].due_date = "2026-12-21".into();
        ws.tasks[1].assignee_id = "u1".into();
    }
    let cols = state
        .workspace()
        .unwrap()
        .board_columns(Some("u1"), "2026-12-21");
    assert_eq!(cols[0].tasks.len(), 2);
    state.apply_action(ProjectsAction::SetFilter(TaskFilter {
        due: crate::selectors::DueWindow::Overdue,
        ..Default::default()
    }));
    let cols = state
        .workspace()
        .unwrap()
        .board_columns(Some("u1"), "2026-12-21");
    assert_eq!(cols[0].tasks.len(), 1);
    assert_eq!(cols[0].tasks[0].id, "t1");
    assert!(crate::selectors::is_overdue(
        &cols[0].tasks[0],
        &state.workspace().unwrap().view.sections,
        "2026-12-21"
    ));
}

#[test]
fn home_projects_respect_archived_toggle() {
    let mut state = ProjectsState::new("w1", None, WorkspaceRole::Member);
    let mut archived = project("p2");
    archived.status = ProjectStatus::Archived as i32;
    state.apply_action(ProjectsAction::ApplyProjects(vec![project("p1"), archived]));
    assert_eq!(state.home_projects().len(), 1);
    state.apply_action(ProjectsAction::SetIncludeArchived(true));
    assert_eq!(state.home_projects().len(), 2);
}

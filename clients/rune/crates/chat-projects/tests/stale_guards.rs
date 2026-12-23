//! Stale async results must not replace a newly selected project/task.

use chat_core::proto::{
    Project, ProjectStatus, ProjectView, ProjectVisibility, Task, TaskPriority,
};
use chat_projects::controller::{ProjectsAction, ProjectsRoute, ProjectsState};
use chat_projects::permissions::WorkspaceRole;

fn project(id: &str) -> Project {
    Project {
        id: id.into(),
        workspace_id: "w1".into(),
        key: id.to_ascii_uppercase(),
        name: format!("Project {id}"),
        visibility: ProjectVisibility::Workspace as i32,
        status: ProjectStatus::Active as i32,
        version: 1,
        caller_permissions: 1 | 2 | 4 | 8 | 16 | 32 | 64,
        ..Default::default()
    }
}

fn view(project_id: &str) -> ProjectView {
    ProjectView {
        project: Some(project(project_id)),
        ..Default::default()
    }
}

fn task(id: &str, project_id: &str) -> Task {
    Task {
        id: id.into(),
        project_id: project_id.into(),
        project_key: project_id.to_ascii_uppercase(),
        section_id: "s1".into(),
        title: format!("Task {id}"),
        rank: "A".into(),
        version: 1,
        priority: TaskPriority::Medium as i32,
        ..Default::default()
    }
}

#[test]
fn stale_project_workspace_result_is_rejected_after_newer_selection() {
    let mut state = ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Owner);
    state.apply_action(ProjectsAction::ApplyProjects(vec![
        project("p1"),
        project("p2"),
    ]));
    state.apply_action(ProjectsAction::OpenProject("p1".into()));
    let epoch_p1 = state.selection_epoch();
    state.apply_action(ProjectsAction::OpenProject("p2".into()));
    let epoch_p2 = state.selection_epoch();
    assert!(epoch_p2 > epoch_p1);

    // Delayed p1 response must not install while p2 is selected.
    state.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view("p1")),
        members: vec![],
        tasks: vec![task("t1", "p1")],
    });
    assert!(
        state.workspace().is_none(),
        "stale p1 workspace must be ignored"
    );

    state.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view("p2")),
        members: vec![],
        tasks: vec![task("t2", "p2")],
    });
    let ws = state.workspace().expect("current p2 workspace applied");
    assert_eq!(ws.project_id(), "p2");
    assert_eq!(ws.tasks.len(), 1);
    assert_eq!(ws.tasks[0].id, "t2");
}

#[test]
fn stale_tasks_and_detail_from_old_project_are_rejected() {
    let mut state = ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Owner);
    state.apply_action(ProjectsAction::ApplyProjects(vec![project("p2")]));
    state.apply_action(ProjectsAction::OpenProject("p2".into()));
    state.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view("p2")),
        members: vec![],
        tasks: vec![task("t2", "p2")],
    });
    state.apply_action(ProjectsAction::ApplyTasks(vec![task("old", "p1")]));
    assert_eq!(
        state.workspace().unwrap().tasks[0].id,
        "t2",
        "tasks from another project must not overwrite p2"
    );

    let mut detail = chat_core::proto::TaskDetail {
        task: Some(task("old", "p1")),
        ..Default::default()
    };
    state.apply_action(ProjectsAction::ApplyDetail {
        detail: Box::new(detail.clone()),
        comments: vec![],
    });
    assert!(state.workspace().unwrap().detail.is_none());
    detail.task = Some(task("t2", "p2"));
    state.apply_action(ProjectsAction::ApplyDetail {
        detail: Box::new(detail),
        comments: vec![],
    });
    assert_eq!(
        state
            .workspace()
            .unwrap()
            .detail
            .as_ref()
            .unwrap()
            .task
            .as_ref()
            .unwrap()
            .id,
        "t2"
    );
}

#[test]
fn route_home_still_accepts_initial_workspace_result() {
    let mut state = ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Owner);
    state.apply_action(ProjectsAction::ApplyProjects(vec![project("p1")]));
    state.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view("p1")),
        members: vec![],
        tasks: vec![task("t1", "p1")],
    });
    assert_eq!(state.route, ProjectsRoute::Home);
    assert!(state.workspace().is_some());
}

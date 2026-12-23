use super::*;

pub(super) fn project(id: &str) -> Project {
    Project {
        id: id.into(),
        workspace_id: "w1".into(),
        key: "OPS".into(),
        name: "Ops".into(),
        visibility: ProjectVisibility::Workspace as i32,
        status: ProjectStatus::Active as i32,
        version: 1,
        caller_permissions: 1 | 2 | 4 | 8 | 16 | 32 | 64,
        ..Default::default()
    }
}

pub(super) fn section(id: &str, kind: SectionKind, rank: &str) -> ProjectSection {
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

pub(super) fn task(id: &str, section_id: &str, rank: &str) -> Task {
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

pub(super) fn member(user_id: &str, role: ProjectRole) -> ProjectMember {
    ProjectMember {
        project_id: "p1".into(),
        user_id: user_id.into(),
        role: role.to_proto() as i32,
        ..Default::default()
    }
}

pub(super) fn view_for(
    project: Project,
    sections: Vec<ProjectSection>,
    labels: Vec<Label>,
) -> ProjectView {
    ProjectView {
        caller_permissions: project.caller_permissions,
        project: Some(project),
        sections,
        labels,
        ..Default::default()
    }
}

pub(super) fn state_with(
    viewer: Option<&str>,
    workspace_role: WorkspaceRole,
    project: Project,
    members: Vec<ProjectMember>,
) -> ProjectsState {
    let mut state = ProjectsState::new("w1", viewer.map(str::to_string), workspace_role);
    state.apply_action(ProjectsAction::ApplyProjects(vec![project.clone()]));
    state.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view_for(
            project,
            vec![
                section("s1", SectionKind::Todo, "A"),
                section("s2", SectionKind::InProgress, "B"),
                section("s3", SectionKind::Done, "C"),
            ],
            vec![],
        )),
        members,
        tasks: vec![
            task("t1", "s1", "A"),
            task("t2", "s1", "B"),
            task("t3", "s2", "A"),
        ],
    });
    state.drain_commands();
    state
}

pub(super) fn move_req(task_id: &str, target: &str, base_version: i64) -> OrderedTaskMove {
    OrderedTaskMove {
        task_id: task_id.into(),
        target_section_id: target.into(),
        after_task_id: None,
        base_version,
    }
}

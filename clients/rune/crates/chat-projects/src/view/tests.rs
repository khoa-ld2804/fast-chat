use super::*;
use chat_core::proto::{ChecklistItem, Project, ProjectMember, ProjectSection, ProjectView};
use rune::{Env, Runtime};

fn demo_state() -> ProjectsState {
    let mut state = ProjectsState::new(
        "w1",
        Some("u1".into()),
        crate::permissions::WorkspaceRole::Member,
    )
    .with_today("2026-12-21");
    state.set_appearance(chat_ui::Palette::Discord, true);
    let project = Project {
        id: "p1".into(),
        workspace_id: "w1".into(),
        key: "OPS".into(),
        name: "Operations".into(),
        description_markdown: "Keep the lights on".into(),
        visibility: chat_core::proto::ProjectVisibility::Workspace as i32,
        status: chat_core::proto::ProjectStatus::Active as i32,
        version: 1,
        caller_permissions: 1 | 2 | 4 | 8 | 16 | 64,
        open_task_count: 2,
        member_count: 1,
        ..Default::default()
    };
    let sections = vec![
        ProjectSection {
            id: "s1".into(),
            project_id: "p1".into(),
            name: "To do".into(),
            kind: SectionKind::Todo as i32,
            rank: "A".into(),
            version: 1,
            ..Default::default()
        },
        ProjectSection {
            id: "s2".into(),
            project_id: "p1".into(),
            name: "Doing".into(),
            kind: SectionKind::InProgress as i32,
            rank: "B".into(),
            version: 1,
            ..Default::default()
        },
        ProjectSection {
            id: "s3".into(),
            project_id: "p1".into(),
            name: "Done".into(),
            kind: SectionKind::Done as i32,
            rank: "C".into(),
            version: 1,
            ..Default::default()
        },
    ];
    let tasks = vec![
        Task {
            id: "t1".into(),
            project_id: "p1".into(),
            project_key: "OPS".into(),
            number: 1,
            task_ref: "OPS-1".into(),
            section_id: "s1".into(),
            title: "Fix login bug".into(),
            description_markdown: "Auth flow".into(),
            assignee_id: "u1".into(),
            priority: TaskPriority::High as i32,
            due_date: "2026-12-20".into(),
            label_ids: vec!["l1".into()],
            rank: "A".into(),
            version: 1,
            ..Default::default()
        },
        Task {
            id: "t2".into(),
            project_id: "p1".into(),
            project_key: "OPS".into(),
            number: 2,
            task_ref: "OPS-2".into(),
            section_id: "s1".into(),
            title: "Write docs".into(),
            priority: TaskPriority::Low as i32,
            due_date: "2026-12-21".into(),
            rank: "B".into(),
            version: 1,
            ..Default::default()
        },
        Task {
            id: "t3".into(),
            project_id: "p1".into(),
            project_key: "OPS".into(),
            number: 3,
            task_ref: "OPS-3".into(),
            section_id: "s3".into(),
            title: "Ship v1".into(),
            priority: TaskPriority::Urgent as i32,
            rank: "C".into(),
            version: 1,
            completed_at: Some(prost_types::Timestamp {
                seconds: 5,
                nanos: 0,
            }),
            ..Default::default()
        },
    ];
    let view = ProjectView {
        project: Some(project.clone()),
        caller_permissions: 1 | 2 | 4 | 8 | 16 | 64,
        sections,
        labels: vec![Label {
            id: "l1".into(),
            project_id: "p1".into(),
            name: "Bug".into(),
            ..Default::default()
        }],
        members: vec![],
        activity_seq: 0,
        unread_notification_count: 0,
    };

    state.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view),
        members: vec![ProjectMember {
            project_id: "p1".into(),
            user_id: "u1".into(),
            role: chat_core::proto::ProjectMemberRole::Lead as i32,
            display_name: "Alex".into(),
            handle: "alex".into(),
            ..Default::default()
        }],
        tasks,
    });
    state.apply_action(ProjectsAction::OpenProject("p1".into()));
    state
}

fn render(mut state: ProjectsState, size: (f32, f32)) -> Runtime<ProjectsState> {
    state.set_appearance(chat_ui::Palette::Discord, true);
    Runtime::new(state, view, size, Env::new(true, 1.0))
}

fn help_for(rt: &Runtime<ProjectsState>, key: &str) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key))
        .and_then(|element| element.help)
}

#[test]
fn home_renders_projects_and_create_entry() {
    let mut state = ProjectsState::new(
        "w1",
        Some("u1".into()),
        crate::permissions::WorkspaceRole::Member,
    );
    let project = Project {
        id: "p1".into(),
        key: "OPS".into(),
        name: "Operations".into(),
        status: chat_core::proto::ProjectStatus::Active as i32,
        visibility: chat_core::proto::ProjectVisibility::Private as i32,
        open_task_count: 3,
        member_count: 2,
        ..Default::default()
    };
    state.apply_action(ProjectsAction::ApplyProjects(vec![project]));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("projects-home").is_some());
    assert!(rt.find("projects-new-button").is_some());
    assert!(rt.find("project-row-p1").is_some());
    assert!(rt.find("nav-projects-my-tasks").is_some());
}

#[test]
fn desktop_board_renders_columns_cards_and_move_controls() {
    let state = demo_state();
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("project-workspace").is_some());
    assert!(rt.find("board-column-s1").is_some());
    assert!(rt.find("board-column-s2").is_some());
    assert!(rt.find("task-card-t1").is_some());
    assert!(rt.find("move-task-t1-next-section").is_some());
    assert!(rt.find("task-card-t2").is_some());
    assert!(rt.find("move-task-t2-up").is_some());
    assert!(rt.find("new-task-button").is_some());
    assert!(rt.find("filter-bar").is_none());
    assert!(rt.find("project-filter-bar").is_some());
    assert!(rt.find("task-search-input").is_some());
    assert_eq!(
        help_for(&rt, "project-back").as_deref(),
        Some("Back to projects")
    );
    assert_eq!(
        help_for(&rt, "project-settings-button").as_deref(),
        Some("Project settings")
    );
}

#[test]
fn mobile_board_uses_single_column_pager() {
    let state = demo_state();
    let mut rt = render(state, (390.0, 844.0));
    rt.frame(0.0);
    assert!(rt.find("task-board-mobile").is_some());
    assert!(rt.find("board-pager").is_some());
    assert!(rt.find("board-pager-prev").is_some());
    assert!(rt.find("board-pager-next").is_some());
    assert!(rt.find("board-column-s1").is_some());
    assert!(rt.find("board-column-s2").is_none());
    assert!(rt.find("desktop-shell").is_none());
}

#[test]
fn mobile_paging_changes_visible_column() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::PageMobileColumn(1));
    assert_eq!(state.mobile_column, 1);
    let mut rt = render(state, (390.0, 844.0));
    rt.frame(0.0);
    assert!(rt.find("board-column-s2").is_some());
    assert!(rt.find("board-column-s1").is_none());
}

#[test]
fn list_view_renders_groups_and_supports_view_switch() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::SetProjectView(ProjectViewKind::List));
    state.apply_action(ProjectsAction::SetFilter(TaskFilter {
        status: StatusFilter::All,
        ..Default::default()
    }));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("task-list").is_some());
    assert!(rt.find("list-group-s1").is_some());
    assert!(rt.find("task-row-t1").is_some());
    assert!(rt.find("list-group-s3").is_some());
    assert!(rt.find("task-row-t3").is_some());
}

#[test]
fn task_detail_panel_shows_checklist_and_comments() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::SelectTask(Some("t1".into())));
    let detail = TaskDetail {
        task: Some(Task {
            id: "t1".into(),
            project_id: "p1".into(),
            project_key: "OPS".into(),
            task_ref: "OPS-1".into(),
            section_id: "s1".into(),
            title: "Fix login bug".into(),
            description_markdown: "Auth flow".into(),
            assignee_id: "u1".into(),
            priority: TaskPriority::High as i32,
            due_date: "2026-12-20".into(),
            label_ids: vec!["l1".into()],
            rank: "A".into(),
            version: 1,
            ..Default::default()
        }),
        labels: vec![],
        checklist: vec![ChecklistItem {
            id: "c1".into(),
            task_id: "t1".into(),
            text: "Repro".into(),
            done: true,
            rank: "A".into(),
            version: 1,
            ..Default::default()
        }],
        links: vec![],
        attachments: vec![],
        watching: true,
        caller_permissions: 3,
        comment_count: 1,
    };
    state.apply_action(ProjectsAction::ApplyDetail {
        detail: Box::new(detail),
        comments: vec![TaskComment {
            id: "m1".into(),
            task_id: "t1".into(),
            author_id: "u2".into(),
            body_markdown: "Looks good".into(),
            version: 1,
            author_display_name: "Bob".into(),
            ..Default::default()
        }],
    });
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("task-detail-panel").is_some());
    assert!(rt.find("task-detail-title").is_some());
    assert!(rt.find("task-checklist").is_some());
    assert!(rt.find("checklist-item-c1").is_some());
    assert!(rt.find("task-comments").is_some());
    assert!(rt.find("comment-m1").is_some());
    assert!(rt.find("comment-input").is_some());
    assert!(rt.find("project-split").is_some());
    assert_eq!(
        help_for(&rt, "task-detail-close").as_deref(),
        Some("Close task details")
    );
}

#[test]
fn mobile_task_detail_replaces_board_body() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::SelectTask(Some("t1".into())));
    let mut rt = render(state, (390.0, 844.0));
    rt.frame(0.0);
    assert!(rt.find("task-detail-panel").is_some());
    assert!(rt.find("task-board-mobile").is_none());
}

#[test]
fn viewer_sees_read_only_board_without_move_controls() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::SetPermissions(
        crate::permissions::CallerPermissions::from_bitmask(1, false),
    ));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("task-card-t1").is_some());
    assert!(rt.find("move-task-t1-next-section").is_none());
    assert!(rt.find("new-task-button").is_none());
    assert!(rt.find("project-settings-button").is_none());
    assert!(rt.find("add-task-s1").is_none());
}

#[test]
fn conflict_offline_and_archived_banners_render() {
    let mut state = demo_state();
    state.offline = true;
    state.announcement = Some("Task moved".into());
    {
        let ws = state.workspace.as_mut().unwrap();
        ws.conflict = Some(crate::controller::ConflictNotice {
            message: "Task changed on the server".into(),
            error: crate::version::ProjectError::from_reason("version_conflict", "stale"),
            task_id: Some("t1".into()),
            can_reload: true,
        });
    }
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("offline-banner").is_some());
    assert!(rt.find("conflict-banner").is_some());
    assert!(rt.find("conflict-reload").is_some());
    assert!(rt.find("projects-announcement").is_some());
}

#[test]
fn overlays_render_for_new_project_new_task_and_delete() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::OpenOverlay(Overlay::NewProject));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("projects-overlay").is_some());
    assert!(rt.find("new-project-name").is_some());
    assert!(rt.find("new-project-submit").is_some());

    let mut state = demo_state();
    state.apply_action(ProjectsAction::OpenOverlay(Overlay::NewTask));
    let mut rt = render(state, (390.0, 844.0));
    rt.frame(0.0);
    assert!(rt.find("new-task-title").is_some());
    assert!(rt.find("new-task-sections").is_some());
    assert!(rt.find("new-task-submit").is_some());

    let mut state = demo_state();
    state.apply_action(ProjectsAction::OpenOverlay(Overlay::DeleteProject));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("delete-project-confirm").is_some());
    assert!(rt.find("delete-project-submit").is_some());
}

#[test]
fn my_tasks_view_lists_assigned_tasks() {
    let mut state = ProjectsState::new(
        "w1",
        Some("u1".into()),
        crate::permissions::WorkspaceRole::Member,
    )
    .with_today("2026-12-21");
    let project = Project {
        id: "p1".into(),
        key: "OPS".into(),
        name: "Operations".into(),
        status: chat_core::proto::ProjectStatus::Active as i32,
        ..Default::default()
    };
    state.apply_action(ProjectsAction::ApplyProjects(vec![project]));
    state.apply_action(ProjectsAction::ApplyMyTasks(vec![Task {
        id: "t1".into(),
        project_id: "p1".into(),
        project_key: "OPS".into(),
        task_ref: "OPS-1".into(),
        title: "Fix login bug".into(),
        due_date: "2026-12-20".into(),
        priority: TaskPriority::High as i32,
        ..Default::default()
    }]));
    state.apply_action(ProjectsAction::Navigate(ProjectsRoute::MyTasks));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("projects-my-tasks").is_some());
    assert!(rt.find("my-task-t1").is_some());
    // Status tabs.
    assert!(rt.find("my-tasks-status-open").is_some());
}

#[test]
fn filter_bar_reflects_active_filter_and_overdue_card_warning() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::SetFilter(TaskFilter {
        due: DueWindow::Overdue,
        ..Default::default()
    }));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("filter-clear").is_some());
    assert!(rt.find("task-card-t1").is_some());
    assert!(rt.find("task-card-t2").is_none());
    assert!(rt.find("task-card-t3").is_none());
}

#[test]
fn submit_new_task_emits_command_and_trims_draft() {
    let mut state = demo_state();
    state.drafts.new_task_title = rune::TextEdit::new("  New task  ");
    state.drafts.new_task_due = rune::TextEdit::new("2026-12-31");
    state.apply_action(ProjectsAction::SubmitNewTask);
    let cmds = state.drain_commands();
    let found = cmds
        .iter()
        .find(|c| matches!(c, crate::controller::ProjectsCommand::CreateTask { .. }));
    match found {
        Some(crate::controller::ProjectsCommand::CreateTask {
            title,
            section_id,
            due_date,
            ..
        }) => {
            assert_eq!(title, "New task");
            assert_eq!(section_id, "s1");
            assert_eq!(due_date, "2026-12-31");
        }
        _ => panic!("expected CreateTask command"),
    }
    // Draft + stable id are retained until the create is acknowledged.
    assert_eq!(state.drafts.new_task_title.text, "New task");
}

#[test]
fn timeline_placeholder_renders() {
    let mut state = demo_state();
    state.apply_action(ProjectsAction::SetProjectView(ProjectViewKind::Timeline));
    let mut rt = render(state, (1280.0, 800.0));
    rt.frame(0.0);
    assert!(rt.find("timeline-placeholder").is_some());
}

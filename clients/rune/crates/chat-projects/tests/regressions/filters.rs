use super::*;

// ------------------------------ H15 theme / H16 filter / H17 drafts ------------------------------

#[test]
fn light_mode_ignores_dark_os() {
    let mut state = ProjectsState::new("w1", None, WorkspaceRole::Member);
    state.set_appearance(chat_ui::Palette::Discord, false);
    let light_on_dark_os = state.tokens(true);
    let light_on_light_os = state.tokens(false);
    assert!(!light_on_dark_os.dark);
    assert_eq!(light_on_dark_os, light_on_light_os);

    state.apply_action(ProjectsAction::SetThemeMode(chat_ui::ThemeMode::System));
    assert!(state.tokens(true).dark);
    assert!(!state.tokens(false).dark);
    state.apply_action(ProjectsAction::SetThemeMode(chat_ui::ThemeMode::Dark));
    assert!(state.tokens(false).dark);
}

#[test]
fn task_filter_translation_does_not_drop_multi_filters_or_overdue() {
    let filter = TaskFilter {
        assignee: AssigneeFilter::User("u9".into()),
        label_ids: vec!["l1".into(), "l2".into()],
        priorities: vec![1, 2],
        due: DueWindow::Overdue,
        status: StatusFilter::Open,
        ..Default::default()
    };
    let req = filter_to_list_tasks_at("p1", &filter, 1, "2026-12-21");
    assert_eq!(
        req.label_id, "",
        "multi-label must stay broad, not first-only"
    );
    assert_eq!(req.priority, None, "multi-priority must stay broad");
    assert_eq!(req.assignee_id, "u9");
    assert_eq!(req.due_before, "2026-12-20");
    assert_eq!(req.due_after, "");
    assert_eq!(req.limit, 200);

    let single = TaskFilter {
        label_ids: vec!["l1".into()],
        priorities: vec![3],
        due: DueWindow::Today,
        status: StatusFilter::Completed,
        assignee: AssigneeFilter::Me,
        ..Default::default()
    };
    let req = filter_to_list_tasks_at("p1", &single, 2, "2026-12-21");
    assert_eq!(req.label_id, "l1");
    assert_eq!(req.priority, Some(3));
    assert_eq!(req.due_before, "2026-12-21");
    assert_eq!(req.due_after, "2026-12-21");
    assert_eq!(
        req.status,
        chat_core::proto::TaskStatusFilter::Completed as i32
    );
    assert_eq!(
        req.assignee_id, "",
        "Me cannot be encoded without viewer id"
    );
}

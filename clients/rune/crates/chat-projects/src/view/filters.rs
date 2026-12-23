use super::*;

pub(crate) fn filter_bar<S: ProjectsHost>(
    _state: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let s = kit_style(t, compact);
    let filter = &ws.filter;
    let mut bar = row()
        .key("project-filter-bar")
        .w_full()
        .px(if compact {
            scale::SPACE_3
        } else {
            scale::SPACE_4
        })
        .py(if compact { scale::SPACE_2 } else { 6.0 })
        .gap(scale::SPACE_1)
        .items_center()
        .flex_wrap()
        .fill(t.surface_0)
        .border_sides([0.0, 0.0, 1.0, 0.0], t.border_subtle);
    // Assignee: Me / Unassigned toggles.
    let me_active = filter.assignee == crate::selectors::AssigneeFilter::Me;
    bar = bar.child(
        chip(t, "Me", me_active)
            .key("filter-assignee-me")
            .role("checkbox")
            .checked(me_active)
            .on_press({
                let filter = filter.clone();
                move |s: &mut S| {
                    let mut next = filter.clone();
                    next.assignee = if next.assignee == crate::selectors::AssigneeFilter::Me {
                        crate::selectors::AssigneeFilter::Any
                    } else {
                        crate::selectors::AssigneeFilter::Me
                    };
                    s.apply_action(ProjectsAction::SetFilter(next));
                }
            }),
    );
    let unassigned_active = filter.assignee == crate::selectors::AssigneeFilter::Unassigned;
    bar = bar.child(
        chip(t, "Unassigned", unassigned_active)
            .key("filter-assignee-unassigned")
            .on_press({
                let filter = filter.clone();
                move |s: &mut S| {
                    let mut next = filter.clone();
                    next.assignee = if next.assignee == crate::selectors::AssigneeFilter::Unassigned
                    {
                        crate::selectors::AssigneeFilter::Any
                    } else {
                        crate::selectors::AssigneeFilter::Unassigned
                    };
                    s.apply_action(ProjectsAction::SetFilter(next));
                }
            }),
    );
    // Priorities: High, Urgent.
    for (priority, label, key) in [
        (TaskPriority::High, "High", "filter-priority-high"),
        (TaskPriority::Urgent, "Urgent", "filter-priority-urgent"),
    ] {
        let value = priority as i32;
        let active = filter.priorities.contains(&value);
        bar = bar.child(
            chip(t, label, active)
                .key(key)
                .role("checkbox")
                .checked(active)
                .on_press({
                    let filter = filter.clone();
                    move |s: &mut S| {
                        let mut next = filter.clone();
                        if next.priorities.contains(&value) {
                            next.priorities.retain(|p| *p != value);
                        } else {
                            next.priorities.push(value);
                        }
                        s.apply_action(ProjectsAction::SetFilter(next));
                    }
                }),
        );
    }
    // Due window: Overdue, Today.
    for (window, label, key) in [
        (DueWindow::Overdue, "Overdue", "filter-due-overdue"),
        (DueWindow::Today, "Today", "filter-due-today"),
    ] {
        let active = filter.due == window;
        let mut c = chip(t, label, active)
            .key(key)
            .role("checkbox")
            .checked(active)
            .on_press({
                let filter = filter.clone();
                move |s: &mut S| {
                    let mut next = filter.clone();
                    next.due = if next.due == window {
                        DueWindow::Any
                    } else {
                        window
                    };
                    s.apply_action(ProjectsAction::SetFilter(next));
                }
            });
        if active && window == DueWindow::Overdue {
            c = c.border(1.0, t.danger);
        }
        bar = bar.child(c);
    }
    // Status: Open vs All (completed toggle).
    let all_active = filter.status == StatusFilter::All;
    bar = bar.child(
        chip(t, "Completed", all_active)
            .key("filter-status-all")
            .role("checkbox")
            .checked(all_active)
            .on_press({
                let filter = filter.clone();
                move |s: &mut S| {
                    let mut next = filter.clone();
                    next.status = if next.status == StatusFilter::All {
                        StatusFilter::Open
                    } else {
                        StatusFilter::All
                    };
                    s.apply_action(ProjectsAction::SetFilter(next));
                }
            }),
    );
    if filter.is_active() {
        bar = bar.child(
            kit_button(&s, "Clear", ButtonVariant::Ghost, ButtonSize::Sm)
                .key("filter-clear")
                .label("Clear")
                .h(28.0)
                .on_press(|s: &mut S| {
                    s.apply_action(ProjectsAction::SetFilter(TaskFilter::default()));
                }),
        );
    }
    // Sort chips.
    bar = bar.child(el().grow(1.0));
    for (sort, label, key) in [
        (chat_core::proto::TaskSort::Board, "Board", "sort-board"),
        (chat_core::proto::TaskSort::Due, "Due", "sort-due"),
        (
            chat_core::proto::TaskSort::Priority,
            "Priority",
            "sort-priority",
        ),
        (
            chat_core::proto::TaskSort::Updated,
            "Updated",
            "sort-updated",
        ),
    ] {
        let active = ws.sort == sort as i32;
        if compact
            && matches!(
                sort,
                chat_core::proto::TaskSort::Priority | chat_core::proto::TaskSort::Updated
            )
        {
            continue;
        }
        bar = bar.child(
            chip(t, label, active)
                .key(key)
                .role("radio")
                .checked(active)
                .on_press(move |s: &mut S| {
                    s.apply_action(ProjectsAction::SetSort(sort as i32));
                }),
        );
    }
    bar
}

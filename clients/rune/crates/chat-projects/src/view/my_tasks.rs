use super::*;

pub(crate) enum MyTaskRow {
    Header {
        project_index: usize,
        count: usize,
    },
    Task {
        project_index: usize,
        task_index: usize,
    },
}

pub(crate) fn my_tasks_view<S: ProjectsHost>(host: &S, t: &ChatTokens, compact: bool) -> El {
    let state = host.projects();
    let s = kit_style(t, compact);
    let mut by_project: std::collections::BTreeMap<&str, Vec<usize>> =
        std::collections::BTreeMap::new();
    for (index, task) in state.my_tasks.iter().enumerate() {
        if task.deleted_at.is_some() {
            continue;
        }
        let keep = match state.my_tasks_status {
            StatusFilter::Open => task.completed_at.is_none(),
            StatusFilter::Completed => task.completed_at.is_some(),
            StatusFilter::All => true,
        };
        if keep {
            by_project
                .entry(task.project_id.as_str())
                .or_default()
                .push(index);
        }
    }
    let mut groups: Vec<(usize, Vec<usize>)> = state
        .projects
        .iter()
        .enumerate()
        .filter_map(|(project_index, p)| {
            by_project.remove(p.id.as_str()).map(|mut list| {
                list.sort_by(|&a, &b| {
                    let a = &state.my_tasks[a];
                    let b = &state.my_tasks[b];
                    compare_rank(&a.rank, &a.id, &b.rank, &b.id)
                });
                (project_index, list)
            })
        })
        .collect();
    groups.sort_by(|a, b| {
        state.projects[a.0]
            .name
            .to_lowercase()
            .cmp(&state.projects[b.0].name.to_lowercase())
    });
    let mut content = col().w_full().gap(scale::SPACE_3);
    content = content.child(page_header(
        &s,
        "My tasks",
        Some("Tasks assigned to you across projects."),
        vec![],
    ));
    let mut tabs: Vec<El> = Vec::new();
    for (status, label, id) in [
        (StatusFilter::Open, "Open", "open"),
        (StatusFilter::Completed, "Completed", "completed"),
        (StatusFilter::All, "All", "all"),
    ] {
        let active = state.my_tasks_status == status;
        tabs.push(
            segment_item(&s, label, active)
                .key(format!("my-tasks-status-{}", id))
                .role("tab")
                .label(label)
                .checked(active)
                .on_press(move |s: &mut S| {
                    s.apply_action(ProjectsAction::SetMyTasksStatus(status));
                }),
        );
    }
    content = content.child(segmented_track(&s, tabs).key("my-tasks-status-tabs"));
    if groups.is_empty() {
        content = content.child(empty_state(
            &s,
            Some(icons::USERS),
            "No tasks assigned",
            Some("Tasks assigned to you across projects appear here."),
            None,
            EmptySize::Md,
        ));
        return centered_page("projects-my-tasks", t, compact, content);
    }
    let total_tasks: usize = groups.iter().map(|(_, tasks)| tasks.len()).sum();
    let list = if total_tasks <= 64 {
        let mut list = col().key("my-tasks-list").w_full().gap(scale::SPACE_3);
        for (project_index, tasks) in &groups {
            let project = &state.projects[*project_index];
            let mut group = Card::new()
                .variant(CardVariant::Outlined)
                .padding(CardPadding::None)
                .gap(scale::SPACE_2)
                .build(&s)
                .key(format!("my-task-group-{}", project.id))
                .w_full()
                .gap(scale::SPACE_1)
                .padding(scale::SPACE_2)
                .fill(t.surface_1)
                .corners(s.corners(Radius::Md))
                .border(1.0, t.border_subtle);
            group = group.child(
                row()
                    .w_full()
                    .gap(scale::SPACE_2)
                    .items_center()
                    .padding(scale::SPACE_1)
                    .child(badge(&s, project.key.clone(), Tone::Neutral))
                    .child(
                        text(&project.name)
                            .font(s.display(16.0, 680.0))
                            .color(t.text_primary)
                            .grow(1.0)
                            .truncate(),
                    )
                    .child(count_badge(&s, tasks.len() as u32, false)),
            );
            for &task_index in tasks {
                let task = &state.my_tasks[task_index];
                group = group.child(my_task_row::<S>(
                    t,
                    &project.id,
                    task,
                    &state.today,
                    compact,
                ));
            }
            list = list.child(group);
        }
        list
    } else {
        let mut rows = Vec::with_capacity(total_tasks + groups.len());
        for (project_index, tasks) in &groups {
            rows.push(MyTaskRow::Header {
                project_index: *project_index,
                count: tasks.len(),
            });
            rows.extend(tasks.iter().map(|&task_index| MyTaskRow::Task {
                project_index: *project_index,
                task_index,
            }));
        }
        let rows_key = Rc::new(rows);
        let rows_build = Rc::clone(&rows_key);
        let tokens = *t;
        col()
            .key("my-tasks-list")
            .w_full()
            .gap(0.0)
            .growth(GrowthSpec::default())
            .virtual_keep_mounted_up_to(24)
            .virtual_rows_key_with(
                rows_key.len(),
                if compact { 60.0 } else { 56.0 },
                move |s: &S, index, emit| match rows_key.get(index) {
                    Some(MyTaskRow::Header { project_index, .. }) => {
                        match s.projects().projects.get(*project_index) {
                            Some(project) => stack_key("my-task-group-", &project.id, emit),
                            None => stack_index_key("my-task-missing-", index, emit),
                        }
                    }
                    Some(MyTaskRow::Task { task_index, .. }) => {
                        match s.projects().my_tasks.get(*task_index) {
                            Some(task) => stack_key("my-task-", &task.id, emit),
                            None => stack_index_key("my-task-missing-", index, emit),
                        }
                    }
                    None => stack_index_key("my-task-missing-", index, emit),
                },
                move |s: &S, index| {
                    let state = s.projects();
                    let style = kit_style(&tokens, compact);
                    match rows_build.get(index) {
                        Some(MyTaskRow::Header {
                            project_index,
                            count,
                        }) => {
                            let Some(project) = state.projects.get(*project_index) else {
                                return col().w_full().h(0.0);
                            };
                            col().w_full().pt(scale::SPACE_3).px(scale::SPACE_2).child(
                                row()
                                    .w_full()
                                    .gap(scale::SPACE_2)
                                    .items_center()
                                    .padding(scale::SPACE_1)
                                    .border_sides([1.0, 1.0, 0.0, 1.0], tokens.border_subtle)
                                    .fill(tokens.surface_1)
                                    .child(badge(&style, project.key.clone(), Tone::Neutral))
                                    .child(
                                        text(&project.name)
                                            .font(style.display(16.0, 680.0))
                                            .color(tokens.text_primary)
                                            .grow(1.0)
                                            .truncate(),
                                    )
                                    .child(count_badge(&style, *count as u32, false)),
                            )
                        }
                        Some(MyTaskRow::Task {
                            project_index,
                            task_index,
                        }) => {
                            let (Some(project), Some(task)) = (
                                state.projects.get(*project_index),
                                state.my_tasks.get(*task_index),
                            ) else {
                                return col().w_full().h(0.0);
                            };
                            col()
                                .w_full()
                                .px(scale::SPACE_2)
                                .fill(tokens.surface_1)
                                .border_sides([0.0, 1.0, 0.0, 1.0], tokens.border_subtle)
                                .child(my_task_row::<S>(
                                    &tokens,
                                    &project.id,
                                    task,
                                    &state.today,
                                    compact,
                                ))
                        }
                        None => col().w_full().h(0.0),
                    }
                },
            )
    };
    content = content.child(list);
    centered_page("projects-my-tasks", t, compact, content)
}

pub(crate) fn my_task_row<S: ProjectsHost>(
    t: &ChatTokens,
    project_id: &str,
    task: &Task,
    today: &str,
    compact: bool,
) -> El {
    let s = kit_style(t, compact);
    let project = project_id.to_string();
    let task_id = task.id.clone();
    let priority = task.priority;
    let done = task.completed_at.is_some();
    let mut r = row()
        .key(format!("my-task-{}", task.id))
        .role("button")
        .label(format!("Open task {}", task.title))
        .w_full()
        .min_h(if compact { 52.0 } else { 44.0 })
        .px(scale::SPACE_2)
        .py(if compact { scale::SPACE_2 } else { 6.0 })
        .gap(scale::SPACE_2)
        .items_center()
        .fill(t.surface_1)
        .hover(t.surface_2)
        .on_press(move |s: &mut S| {
            s.apply_action(ProjectsAction::OpenTask {
                project_id: project.clone(),
                task_id: task_id.clone(),
            });
        });
    r = s.radius(r, Radius::Sm);
    r = s.border(r, kit::BorderKind::Subtle);
    if !task.task_ref.is_empty() {
        r = r.child(badge(&s, task.task_ref.clone(), Tone::Neutral));
    }
    r = r.child(
        text(&task.title)
            .font(s.ui(13.0, 500.0))
            .color(t.text_primary)
            .grow(1.0)
            .min_w(0.0)
            .truncate(),
    );
    if !task.due_date.is_empty() {
        r = r.child(due_badge(&s, &task.due_date, today, done));
    }
    if !compact {
        r = r.child(priority_badge_el(&s, priority));
    }
    r.child(icon(icons::CHEVRON_RIGHT, 14.0).color(t.text_tertiary))
}

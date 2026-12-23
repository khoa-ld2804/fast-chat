use super::*;

/* ------------------------------ List / Timeline / Activity ------------------------------ */

pub(crate) enum TaskListRow {
    Header {
        key: String,
        label: String,
        count: usize,
    },
    Task(Task),
}

pub(crate) fn list_view<S: ProjectsHost>(
    host: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let state = host.projects();
    let s = kit_style(t, compact);
    let groups = ws.list_groups(state.viewer_id.as_deref(), state.today_iso());
    let mut root = col().key("task-list").w_full().grow(1.0).min_h(0.0);
    if groups.is_empty() {
        return empty_state(
            &s,
            Some(icons::LIST),
            "No tasks match",
            Some("Try clearing filters or changing the search query."),
            None,
            EmptySize::Md,
        );
    }
    let mut rows = Vec::new();
    for group in groups {
        let count = group.tasks.len();
        rows.push(TaskListRow::Header {
            key: group.key,
            label: group.label,
            count,
        });
        rows.extend(group.tasks.into_iter().map(TaskListRow::Task));
    }
    let rows_key = Rc::new(rows);
    let rows_build = Rc::clone(&rows_key);
    let tokens = *t;
    let list = col()
        .key("task-list-rows")
        .w_full()
        .gap(0.0)
        .growth(GrowthSpec::default())
        .virtual_keep_mounted_up_to(24)
        .virtual_rows_key_with(
            rows_key.len(),
            if compact { 52.0 } else { 40.0 },
            move |_s: &S, index, emit| match rows_key.get(index) {
                Some(TaskListRow::Header { key, .. }) => stack_key("list-group-", key, emit),
                Some(TaskListRow::Task(task)) => stack_key("task-row-", &task.id, emit),
                None => stack_index_key("task-row-missing-", index, emit),
            },
            move |s: &S, index| match rows_build.get(index) {
                Some(TaskListRow::Header { label, count, .. }) => {
                    let row = row()
                        .w_full()
                        .h(32.0)
                        .px(scale::SPACE_2)
                        .gap(scale::SPACE_2)
                        .items_center()
                        .border_sides([0.0, 0.0, 1.0, 0.0], tokens.border_subtle)
                        .child(
                            text(label)
                                .font(kit_style(&tokens, compact).ui(12.5, 620.0))
                                .color(tokens.text_primary),
                        )
                        .child(
                            text(format!("{count}"))
                                .font(kit_style(&tokens, compact).mono(10.5, 450.0))
                                .color(tokens.text_tertiary),
                        );
                    if index == 0 {
                        col().key("list-group-row").w_full().child(row)
                    } else {
                        col()
                            .key("list-group-row")
                            .w_full()
                            .pt(scale::SPACE_2)
                            .child(row)
                    }
                }
                Some(TaskListRow::Task(task)) => {
                    let state = s.projects();
                    let Some(ws) = state.workspace.as_ref() else {
                        return col().w_full().h(0.0);
                    };
                    let s = kit_style(&tokens, compact);
                    let t = &tokens;
                    let selected = ws.selected_task_id.as_deref() == Some(task.id.as_str());
                    let id = task.id.clone();
                    let done = ws
                        .view
                        .sections
                        .iter()
                        .find(|sec| sec.id == task.section_id)
                        .map(|sec| sec.kind == SectionKind::Done as i32)
                        .unwrap_or(task.completed_at.is_some());
                    let mut r = row()
                        .key("task-row")
                        .role("button")
                        .label(format!("Open task {}", task.title))
                        .w_full()
                        .min_h(if compact { 52.0 } else { 40.0 })
                        .px(scale::SPACE_2)
                        .py(if compact { 6.0 } else { 0.0 })
                        .gap(scale::SPACE_2)
                        .items_center()
                        .fill(if selected { t.accent_soft } else { t.surface_0 })
                        .hover(t.surface_2)
                        .on_press(move |s: &mut S| {
                            s.apply_action(ProjectsAction::SelectTask(Some(id.clone())));
                        });
                    if selected {
                        r = r.border(1.0, t.accent_border);
                    } else {
                        r = r.border(1.0, t.border_subtle);
                    }
                    r = s.radius(r, Radius::Sm);
                    if !task.task_ref.is_empty() {
                        r = r.child(
                            text(&task.task_ref)
                                .font(s.mono(10.5, 450.0))
                                .color(t.text_tertiary),
                        );
                    }
                    r = r.child(
                        text(&task.title)
                            .font(s.ui(13.0, 450.0))
                            .color(if done {
                                t.text_tertiary
                            } else {
                                t.text_primary
                            })
                            .grow(1.0)
                            .min_w(0.0)
                            .truncate(),
                    );
                    let today = state.today_iso();
                    if compact {
                        if !task.due_date.is_empty() {
                            r = r.child(due_badge(&s, &task.due_date, today, done));
                        }
                    } else {
                        if let Some(assignee) =
                            ws.members.iter().find(|m| m.user_id == task.assignee_id)
                        {
                            r = r.child(
                                text(if assignee.display_name.is_empty() {
                                    assignee.user_id.clone()
                                } else {
                                    assignee.display_name.clone()
                                })
                                .font(s.ui(12.0, 400.0))
                                .color(t.text_secondary),
                            );
                        }
                        r = r.child(priority_badge_el(&s, task.priority));
                        if !task.due_date.is_empty() {
                            let due = due_state(&task.due_date, today);
                            r = r.child(
                                text(format_due_label(&task.due_date, today))
                                    .font(s.ui(11.5, 500.0))
                                    .color(due_color(t, due)),
                            );
                        }
                    }
                    r
                }
                None => col().w_full().h(0.0),
            },
        );
    root = root.child(
        col()
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(
                col()
                    .w_full()
                    .px(if compact {
                        scale::SPACE_3
                    } else {
                        scale::SPACE_4
                    })
                    .py(scale::SPACE_2)
                    .child(list),
            ),
    );
    root
}

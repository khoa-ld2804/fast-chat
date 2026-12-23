use super::*;

/* ------------------------------ Task detail panel ------------------------------ */

pub(crate) fn task_detail_panel<S: ProjectsHost>(
    host: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let state = host.projects();
    let Some(task_id) = ws.selected_task_id.as_deref() else {
        return col().key("task-detail-panel");
    };
    let s = kit_style(t, compact);
    let Some(task) = ws.task(task_id) else {
        return col()
            .key("task-detail-panel")
            .w_full()
            .padding(scale::SPACE_4)
            .child(kit::meta_text(&s, "Loading task…"));
    };
    let detail: Option<&TaskDetail> = ws
        .detail
        .as_ref()
        .filter(|d| d.task.as_ref().map(|dt| dt.id == task.id).unwrap_or(false));
    let editable = ws.permissions.edit_tasks && !ws.archived();
    let mut panel = col()
        .key("task-detail-panel")
        .role("region")
        .label("Task details")
        .h_full()
        .min_h(0.0)
        .min_w(0.0)
        .fill(t.surface_1);
    if compact {
        panel = panel.w_full();
    } else {
        panel = panel.w(400.0);
    }
    let mut header = row()
        .w_full()
        .h(if compact { 46.0 } else { 50.0 })
        .px(scale::SPACE_3)
        .gap(scale::SPACE_2)
        .items_center()
        .border_sides([0.0, 0.0, 1.0, 0.0], t.border_subtle)
        .child(kit::kbd(&s, task.task_ref.clone()))
        .child(kit::meta_text(&s, "Task details").grow(1.0));
    if ws.permissions.edit_tasks {
        header = header.child(
            kit_button(&s, "Delete", ButtonVariant::Danger, ButtonSize::Sm)
                .key("task-detail-delete")
                .label("Delete task")
                .h(28.0)
                .px(8.0)
                .on_press(|s: &mut S| s.apply_action(ProjectsAction::DeleteSelectedTask)),
        );
    }
    header = header.child(
        Tooltip::label("Close task details")
            .side(TooltipSide::Left)
            .attach(
                icon_button(&s, icons::X, "Close task details")
                    .size(30.0, 30.0)
                    .key("task-detail-close")
                    .label("Close task details"),
            )
            .on_press(|s: &mut S| s.apply_action(ProjectsAction::SelectTask(None))),
    );
    panel = panel.child(header);
    let mut body = col().w_full().padding(scale::SPACE_3).gap(scale::SPACE_3);
    body = body.child(
        text(&task.title)
            .key("task-detail-title")
            .font(s.display(18.0, 700.0))
            .color(t.text_primary)
            .wrap(),
    );
    let mut desc_col = col().w_full().gap(4.0);
    desc_col = desc_col.child(
        text("DESCRIPTION")
            .font(s.mono(9.5, 600.0))
            .color(t.text_tertiary),
    );
    if !task.description_markdown.is_empty() {
        desc_col = desc_col.child(
            text(&task.description_markdown)
                .key("task-detail-description")
                .font(s.ui(13.0, 400.0))
                .color(t.text_secondary)
                .wrap(),
        );
    } else {
        desc_col = desc_col.child(kit::meta_text(&s, "No description yet."));
    }
    body = body.child(desc_col);
    // Metadata rows.
    let due = if task.due_date.is_empty() {
        "No due date".to_string()
    } else {
        format_due_label(&task.due_date, &state.today)
    };
    let due_state_value = due_state(&task.due_date, &state.today);
    let assignee = ws
        .members
        .iter()
        .find(|m| m.user_id == task.assignee_id)
        .map(|m| m.display_name.clone())
        .unwrap_or_else(|| {
            if task.assignee_id.is_empty() {
                "Unassigned".into()
            } else {
                task.assignee_id.clone()
            }
        });
    let mut meta = col().w_full().gap(6.0).key("task-detail-meta");
    meta = meta.child(meta_row(
        &s,
        t,
        "Assignee",
        assignee,
        t.text_primary,
        "meta-assignee",
    ));
    meta = meta.child(meta_row(
        &s,
        t,
        "Priority",
        priority_label(task.priority).into(),
        t.text_primary,
        "meta-priority",
    ));
    meta = meta.child(meta_row(
        &s,
        t,
        "Due",
        due,
        due_color(t, due_state_value),
        "meta-due",
    ));
    if !task.label_ids.is_empty() {
        let labels: Vec<String> = task
            .label_ids
            .iter()
            .map(|id| {
                ws.view
                    .labels
                    .iter()
                    .find(|l| &l.id == id)
                    .map(|l| l.name.clone())
                    .unwrap_or_else(|| id.clone())
            })
            .collect();
        meta = meta.child(meta_row(
            &s,
            t,
            "Labels",
            labels.join(", "),
            t.text_primary,
            "meta-labels",
        ));
    }
    body = body.child(meta);
    // Watch toggle.
    let watching = detail
        .map(|d| d.watching || d.task.as_ref().map(|dt| dt.watching).unwrap_or(false))
        .unwrap_or(task.watching);
    let toggle = kit::switch(&s, watching)
        .key("task-watch-toggle")
        .label("Toggle watch")
        .on_press(|s: &mut S| s.apply_action(ProjectsAction::ToggleWatch));
    let mut watch_row = row()
        .key("task-watch-row")
        .w_full()
        .gap(scale::SPACE_2)
        .items_center()
        .child(toggle)
        .child(
            text(if watching { "Watching" } else { "Not watching" })
                .font(s.ui(12.5, 500.0))
                .color(t.text_primary),
        );
    if !ws.permissions.view {
        watch_row = watch_row.opacity(0.55);
    }
    body = body.child(watch_row);
    // Checklist.
    let checklist: &[chat_core::proto::ChecklistItem] =
        detail.map(|d| d.checklist.as_slice()).unwrap_or(&[]);
    let (done_count, total_count, _pct) = crate::selectors::checklist_progress(checklist);
    let mut checklist_col = col().w_full().gap(6.0).key("task-checklist");
    checklist_col = checklist_col.child(
        row()
            .w_full()
            .gap(scale::SPACE_2)
            .items_center()
            .child(
                text("Checklist")
                    .font(s.mono(10.0, 600.0))
                    .color(t.text_tertiary)
                    .grow(1.0),
            )
            .child(
                text(format!("{done_count} of {total_count} done"))
                    .font(s.mono(10.0, 450.0))
                    .color(t.text_tertiary),
            ),
    );
    if total_count > 0 {
        checklist_col = checklist_col.child(progress_bar(
            &s,
            if compact { 300.0 } else { 320.0 },
            _pct as f32 / 100.0,
            Tone::Success,
        ));
    }
    for item in checklist {
        let item_id = item.id.clone();
        let mut item_row = row()
            .key(format!("checklist-item-{}", item.id))
            .w_full()
            .min_h(30.0)
            .gap(scale::SPACE_2)
            .items_center()
            .child(kit::checkbox(&s, item.done))
            .child(
                text(&item.text)
                    .font(s.ui(12.5, 400.0))
                    .color(if item.done {
                        t.text_tertiary
                    } else {
                        t.text_primary
                    })
                    .grow(1.0)
                    .wrap(),
            );
        if editable {
            item_row = item_row
                .on_press({
                    let item_id = item.id.clone();
                    move |s: &mut S| {
                        s.apply_action(ProjectsAction::ToggleChecklistItem(item_id.clone()));
                    }
                })
                .child(
                    icon_button(&s, icons::CHECK, "Mark done")
                        .size(26.0, 26.0)
                        .key(format!("checklist-toggle-{}", item.id))
                        .label(format!(
                            "Mark {} {}",
                            item.text,
                            if item.done { "not done" } else { "done" }
                        ))
                        .on_press(move |s: &mut S| {
                            s.apply_action(ProjectsAction::ToggleChecklistItem(item_id.clone()));
                        }),
                );
        } else {
            item_row = item_row.child(
                kit_button(&s, "Done", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key(format!("checklist-toggle-{}", item.id))
                    .label(format!(
                        "Mark {} {}",
                        item.text,
                        if item.done { "not done" } else { "done" }
                    ))
                    .h(26.0),
            );
        }
        checklist_col = checklist_col.child(item_row);
    }
    if editable {
        let input = text_input(&state.drafts.new_checklist_item, t.body())
            .key("checklist-input")
            .label("Add checklist item")
            .placeholder("Add checklist item", t.text_tertiary)
            .color(t.text_primary)
            .w_full()
            .h_full()
            .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_checklist_item)
            .on_submit(|s: &mut S, _tx: &mut rune::Tx| {
                s.apply_action(ProjectsAction::AddChecklistItem);
            });
        checklist_col = checklist_col.child(
            row()
                .w_full()
                .gap(scale::SPACE_2)
                .items_center()
                .child(
                    row()
                        .grow(1.0)
                        .min_w(0.0)
                        .child(kit::Field::new(input).build(&s)),
                )
                .child(
                    kit_button(&s, "Add item", ButtonVariant::Secondary, ButtonSize::Sm)
                        .key("checklist-add")
                        .label("Add checklist item")
                        .h(32.0)
                        .on_press(|s: &mut S| s.apply_action(ProjectsAction::AddChecklistItem)),
                ),
        );
    }
    body = body.child(checklist_col);
    // Comments.
    let mut comments_col = col()
        .w_full()
        .gap(scale::SPACE_2)
        .key("task-comments")
        .child(divider(&s))
        .child(
            row()
                .w_full()
                .gap(scale::SPACE_2)
                .items_center()
                .child(
                    text("COMMENTS")
                        .font(s.mono(9.5, 600.0))
                        .color(t.text_tertiary)
                        .grow(1.0),
                )
                .child(
                    text(format!(
                        "{}",
                        detail
                            .map(|d| d.comment_count)
                            .unwrap_or(ws.comments.len() as u32)
                    ))
                    .font(s.mono(10.0, 450.0))
                    .color(t.text_tertiary),
                ),
        );
    if ws.comments.is_empty() {
        comments_col = comments_col.child(kit::meta_text(&s, "No comments yet."));
    }
    for comment in &ws.comments {
        comments_col = comments_col.child(comment_row::<S>(host, ws, t, comment));
    }
    if ws.permissions.comment {
        let input = text_input(&state.drafts.new_comment, t.body())
            .key("comment-input")
            .label("Write a comment")
            .placeholder("Write a comment", t.text_tertiary)
            .color(t.text_primary)
            .w_full()
            .h_full()
            .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_comment)
            .on_submit(|s: &mut S, _tx: &mut rune::Tx| {
                s.apply_action(ProjectsAction::SubmitComment);
            });
        comments_col = comments_col.child(
            row()
                .w_full()
                .gap(scale::SPACE_2)
                .items_center()
                .child(
                    row()
                        .grow(1.0)
                        .min_w(0.0)
                        .child(kit::Field::new(input).build(&s)),
                )
                .child(
                    kit_button(&s, "Comment", ButtonVariant::Primary, ButtonSize::Sm)
                        .key("comment-submit")
                        .label("Comment")
                        .h(if compact { scale::TOUCH_TARGET } else { 36.0 })
                        .on_press(|s: &mut S| s.apply_action(ProjectsAction::SubmitComment)),
                ),
        );
    } else {
        comments_col =
            comments_col.child(kit::meta_text(&s, "Viewers cannot comment on this task."));
    }
    body = body.child(comments_col);
    panel = panel.child(
        col()
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(body),
    );
    panel
}

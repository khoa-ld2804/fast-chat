use super::*;

pub(crate) fn task_card<S: ProjectsHost>(
    host: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    task: &Task,
    column_tasks: &[Task],
    index: usize,
    compact: bool,
) -> El {
    let state = host.projects();
    let s = kit_style(t, compact);
    let selected = ws.selected_task_id.as_deref() == Some(task.id.as_str());
    let editable = ws.permissions.edit_tasks && !ws.archived();
    let task_id = task.id.clone();
    let done = ws
        .view
        .sections
        .iter()
        .find(|sec| sec.id == task.section_id)
        .map(|sec| sec.kind == SectionKind::Done as i32)
        .unwrap_or(task.completed_at.is_some());
    let variant = if selected {
        kit::TaskCardVariant::Selected
    } else if done {
        kit::TaskCardVariant::Completed
    } else {
        kit::TaskCardVariant::Default
    };
    let mut card = kit::TaskCard::new(task.task_ref.clone(), task.title.clone()).variant(variant);
    if let Some(priority) = priority_kit(task.priority) {
        card = card.priority(priority);
    }
    let task_labels: Vec<&Label> = task
        .label_ids
        .iter()
        .filter_map(|id| ws.view.labels.iter().find(|l| &l.id == id))
        .collect();
    for label in task_labels.iter().take(3) {
        card = card.label(label.name.clone(), label_tone(label.tone));
    }
    if let Some(assignee) = ws.members.iter().find(|m| m.user_id == task.assignee_id) {
        let initials = if assignee.display_name.is_empty() {
            "?".to_string()
        } else {
            initials_of(&assignee.display_name)
        };
        card = card.assignee(initials);
    }
    if !task.due_date.is_empty() {
        let overdue = !done && due_state(&task.due_date, &state.today) == DueState::Overdue;
        card = card
            .due(format_due_label(&task.due_date, &state.today))
            .overdue(overdue);
    }
    if let Some(detail) = ws.detail.as_ref().filter(|d| {
        d.task.as_ref().map(|dt| dt.id == task.id).unwrap_or(false) && !d.checklist.is_empty()
    }) {
        let (done_count, total_count, _) = crate::selectors::checklist_progress(&detail.checklist);
        card = card.meta(format!("{done_count}/{total_count}"));
    }
    let mut el_card = card
        .build(&s)
        .key(format!("task-card-{}", task.id))
        .role("button")
        .label(format!("Open task {} {}", task.task_ref, task.title))
        .on_press(move |s: &mut S| {
            s.apply_action(ProjectsAction::SelectTask(Some(task_id.clone())));
        });
    // Keyboard move controls.
    let mut moves = row().w_full().gap(2.0).items_center();
    if editable {
        let sections = sorted_sections(&ws.view.sections);
        let section_pos = sections
            .iter()
            .position(|s| s.id == task.section_id)
            .unwrap_or(0);
        if section_pos > 0 {
            let prev_section = sections[section_pos - 1].id.clone();
            let id = task.id.clone();
            let version = task.version;
            moves = moves.child(
                icon_button(&s, icons::ARROW_UP, "Move to previous section")
                    .size(
                        if compact { 32.0 } else { 24.0 },
                        if compact { 32.0 } else { 24.0 },
                    )
                    .key(format!("move-task-{}-prev-section", task.id))
                    .label("Move to previous section")
                    .on_press(move |s: &mut S| {
                        let _ = s.optimistic_move_task(crate::ordering::OrderedTaskMove {
                            task_id: id.clone(),
                            target_section_id: prev_section.clone(),
                            after_task_id: None,
                            base_version: version,
                        });
                    }),
            );
        }
        if section_pos + 1 < sections.len() {
            let next_section = sections[section_pos + 1].id.clone();
            let id = task.id.clone();
            let version = task.version;
            moves = moves.child(
                icon_button(&s, icons::ARROW_DOWN, "Move to next section")
                    .size(
                        if compact { 32.0 } else { 24.0 },
                        if compact { 32.0 } else { 24.0 },
                    )
                    .key(format!("move-task-{}-next-section", task.id))
                    .label("Move to next section")
                    .on_press(move |s: &mut S| {
                        let _ = s.optimistic_move_task(crate::ordering::OrderedTaskMove {
                            task_id: id.clone(),
                            target_section_id: next_section.clone(),
                            after_task_id: None,
                            base_version: version,
                        });
                    }),
            );
        }
        if column_tasks.len() > 1 && index > 0 {
            let after = if index >= 2 {
                Some(column_tasks[index - 2].id.clone())
            } else {
                None
            };
            let id = task.id.clone();
            let section = task.section_id.clone();
            let version = task.version;
            moves = moves.child(
                icon_button(&s, icons::ARROW_UP, "Move up")
                    .size(
                        if compact { 32.0 } else { 24.0 },
                        if compact { 32.0 } else { 24.0 },
                    )
                    .key(format!("move-task-{}-up", task.id))
                    .label("Move up")
                    .on_press(move |s: &mut S| {
                        let _ = s.optimistic_move_task(crate::ordering::OrderedTaskMove {
                            task_id: id.clone(),
                            target_section_id: section.clone(),
                            after_task_id: after.clone(),
                            base_version: version,
                        });
                    }),
            );
        }
        if column_tasks.len() > 1 && index + 1 < column_tasks.len() {
            let after = Some(column_tasks[index].id.clone());
            let id = task.id.clone();
            let section = task.section_id.clone();
            let version = task.version;
            moves = moves.child(
                icon_button(&s, icons::ARROW_DOWN, "Move down")
                    .size(
                        if compact { 32.0 } else { 24.0 },
                        if compact { 32.0 } else { 24.0 },
                    )
                    .key(format!("move-task-{}-down", task.id))
                    .label("Move down")
                    .on_press(move |s: &mut S| {
                        let _ = s.optimistic_move_task(crate::ordering::OrderedTaskMove {
                            task_id: id.clone(),
                            target_section_id: section.clone(),
                            after_task_id: after.clone(),
                            base_version: version,
                        });
                    }),
            );
        }
    }
    let reveal = selected;
    let moves = if reveal {
        moves.opacity(0.85)
    } else {
        moves.opacity(0.0).h(0.0).min_h(0.0)
    };
    el_card = el_card.child(moves);
    el_card
}

use super::*;

/* ------------------------------ Board ------------------------------ */

pub(crate) fn sorted_sections(sections: &[ProjectSection]) -> Vec<&ProjectSection> {
    let mut out: Vec<&ProjectSection> = sections.iter().collect();
    out.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
    out
}

pub(crate) fn sorted_task_refs<'a>(
    tasks: &'a [Task],
    sort: chat_core::proto::TaskSort,
) -> Vec<&'a Task> {
    let mut out: Vec<&Task> = tasks.iter().filter(|t| t.deleted_at.is_none()).collect();
    match sort {
        chat_core::proto::TaskSort::Board | chat_core::proto::TaskSort::Unspecified => {
            out.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
        }
        chat_core::proto::TaskSort::Due => {
            out.sort_by(|a, b| {
                let da = if a.due_date.is_empty() {
                    "9999-12-31"
                } else {
                    a.due_date.as_str()
                };
                let db = if b.due_date.is_empty() {
                    "9999-12-31"
                } else {
                    b.due_date.as_str()
                };
                da.cmp(db)
                    .then_with(|| compare_rank(&a.rank, &a.id, &b.rank, &b.id))
            });
        }
        chat_core::proto::TaskSort::Priority => {
            out.sort_by(|a, b| {
                priority_order(b.priority)
                    .cmp(&priority_order(a.priority))
                    .then_with(|| compare_rank(&a.rank, &a.id, &b.rank, &b.id))
            });
        }
        chat_core::proto::TaskSort::Updated => {
            out.sort_by(|a, b| {
                let ta = crate::date::timestamp_to_ms(a.updated_at.as_ref());
                let tb = crate::date::timestamp_to_ms(b.updated_at.as_ref());
                tb.cmp(&ta)
                    .then_with(|| compare_rank(&a.rank, &a.id, &b.rank, &b.id))
            });
        }
    }
    out
}

pub(crate) fn section_move_controls<S: ProjectsHost>(
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    section: &ProjectSection,
) -> El {
    let s = kit_style(t, false);
    let sections = sorted_sections(&ws.view.sections);
    let index = sections
        .iter()
        .position(|s| s.id == section.id)
        .unwrap_or(0);
    let can = ws.permissions.manage_sections;
    let mut controls = row().gap(2.0).items_center();
    if index > 0 {
        let before_prev = if index >= 2 {
            Some(sections[index - 2].id.clone())
        } else {
            None
        };
        let id = section.id.clone();
        let version = section.version;
        let mut b = icon_button(&s, icons::ARROW_UP, "Move section left")
            .size(0.0, 0.0)
            .opacity(0.0)
            .key(format!("move-section-{}-left", section.id))
            .label("Move section left");
        if can {
            b = b.on_press(move |s: &mut S| {
                let after = before_prev.clone();
                s.apply_action(ProjectsAction::MoveSection {
                    section_id: id.clone(),
                    base_version: version,
                    after_section_id: after,
                });
            });
        }
        controls = controls.child(b.opacity(0.0));
    }
    if index + 1 < sections.len() {
        let next_id = sections[index + 1].id.clone();
        let id = section.id.clone();
        let version = section.version;
        let mut b = icon_button(&s, icons::ARROW_DOWN, "Move section right")
            .size(0.0, 0.0)
            .opacity(0.0)
            .key(format!("move-section-{}-right", section.id))
            .label("Move section right");
        if can {
            b = b.on_press(move |s: &mut S| {
                let after = Some(next_id.clone());
                s.apply_action(ProjectsAction::MoveSection {
                    section_id: id.clone(),
                    base_version: version,
                    after_section_id: after,
                });
            });
        }
        controls = controls.child(b.opacity(0.0));
    }
    // Column overflow affordance (`…`) per web; move actions live in the
    // section menu/controls and stay collapsed by default.
    let marker = icon_button(&s, icons::MORE_HORIZONTAL, "Section actions").size(24.0, 24.0);
    controls.child(marker)
}

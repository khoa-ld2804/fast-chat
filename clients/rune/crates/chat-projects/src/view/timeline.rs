use super::*;

pub(crate) fn timeline_placeholder(ws: &crate::controller::ProjectWorkspace, t: &ChatTokens) -> El {
    let s = kit_style(t, false);
    let tasks = sorted_task_refs(&ws.tasks, chat_core::proto::TaskSort::Due);
    let mut list = col().w_full().gap(scale::SPACE_2);
    for task in tasks {
        if task.due_date.is_empty() {
            continue;
        }
        let mut item = row()
            .key(format!("timeline-task-{}", task.id))
            .w_full()
            .gap(scale::SPACE_2)
            .items_center()
            .padding(scale::SPACE_2)
            .fill(t.surface_1)
            .border(1.0, t.border_subtle)
            .child(badge(&s, task.due_date.clone(), Tone::Neutral))
            .child(
                text(&task.title)
                    .font(s.ui(12.5, 400.0))
                    .color(t.text_primary)
                    .grow(1.0)
                    .truncate(),
            );
        item = s.radius(item, Radius::Sm);
        list = list.child(item);
    }
    col()
        .key("timeline-placeholder")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .padding(scale::SPACE_4)
        .gap(scale::SPACE_2)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .child(
            text("Timeline (preview)")
                .font(s.display(17.0, 680.0))
                .color(t.text_primary),
        )
        .child(
            text("Placeholder: tasks with due dates, ordered by due date.")
                .font(s.ui(12.5, 400.0))
                .color(t.text_secondary),
        )
        .child(list)
}

pub(crate) fn activity_view(ws: &crate::controller::ProjectWorkspace, t: &ChatTokens) -> El {
    let s = kit_style(t, false);
    let tasks = sorted_task_refs(&ws.tasks, chat_core::proto::TaskSort::Updated);
    let mut list = col().w_full().gap(scale::SPACE_1);
    for task in tasks.iter().take(50) {
        let label = if task.completed_at.is_some() {
            "Completed"
        } else {
            "Updated"
        };
        let mut item = row()
            .key(format!("activity-task-{}", task.id))
            .w_full()
            .gap(scale::SPACE_2)
            .items_center()
            .padding(scale::SPACE_2)
            .fill(t.surface_1)
            .border(1.0, t.border_subtle)
            .child(badge(&s, label, Tone::Neutral))
            .child(
                text(&task.title)
                    .font(s.ui(12.5, 400.0))
                    .color(t.text_primary)
                    .grow(1.0)
                    .truncate(),
            )
            .child(
                text(timestamp_to_iso_date(task.updated_at.as_ref()))
                    .font(s.mono_label())
                    .color(t.text_tertiary),
            );
        item = s.radius(item, Radius::Sm);
        list = list.child(item);
    }
    col()
        .key("activity-view")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .padding(scale::SPACE_4)
        .gap(scale::SPACE_2)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .child(
            text("Activity (preview)")
                .font(s.display(17.0, 680.0))
                .color(t.text_primary),
        )
        .child(
            text(
                "Placeholder: local recent-task list; server activity/audit feed is not wired yet.",
            )
            .font(s.ui(12.5, 400.0))
            .color(t.text_secondary),
        )
        .child(list)
}

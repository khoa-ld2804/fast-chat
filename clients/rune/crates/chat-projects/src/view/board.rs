use super::*;

pub(crate) fn board_column<S: ProjectsHost>(
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    column: Rc<crate::selectors::BoardColumn>,
    compact: bool,
) -> El {
    let s = kit_style(t, compact);
    let section = &column.section;
    let mut col_el = col()
        .key(format!("board-column-{}", section.id))
        .role("region")
        .label(format!("{} column", section.name))
        .w(if compact { 0.0 } else { 296.0 })
        .min_w(if compact { 0.0 } else { 260.0 })
        .h_full()
        .min_h(0.0)
        .gap(0.0)
        .fill(t.surface_1);
    if compact {
        col_el = col_el.w_full();
    }
    col_el = s.radius(col_el, Radius::Md);
    col_el = s.border(col_el, kit::BorderKind::Subtle);
    let mut header = row()
        .w_full()
        .px(10.0)
        .py(8.0)
        .gap(6.0)
        .items_center()
        .border_sides([0.0, 0.0, 1.0, 0.0], t.border_subtle)
        .child(el().size(6.0, 6.0).radius(3.0).fill(t.accent))
        .child(
            text(&section.name)
                .font(s.ui(12.5, 620.0))
                .color(t.text_primary)
                .grow(1.0)
                .min_w(0.0)
                .truncate(),
        )
        .child(
            text(format!("{}", column.count))
                .font(s.mono(10.5, 450.0))
                .color(t.text_tertiary),
        );
    if ws.permissions.edit_tasks && !ws.archived() {
        let section_id = section.id.clone();
        header = header.child(
            icon_button(&s, icons::PLUS, format!("Add task to {}", section.name))
                .size(24.0, 24.0)
                .key(format!("add-task-header-{}", section.id))
                .label(format!("Add task to {}", section.name))
                .on_press(move |s: &mut S| {
                    s.apply_action(ProjectsAction::SetNewTaskSection(section_id.clone()));
                    s.apply_action(ProjectsAction::OpenOverlay(Overlay::NewTask));
                }),
        );
    }
    header = header.child(section_move_controls::<S>(ws, t, section));
    col_el = col_el.child(header);
    let tokens = *t;
    let card_count = column.tasks.len();
    let cards = if card_count == 0 {
        let empty = col()
            .w_full()
            .center()
            .px(10.0)
            .py(16.0)
            .fill(t.surface_0)
            .child(
                text("No tasks")
                    .font(s.ui(12.0, 400.0))
                    .color(t.text_tertiary),
            );
        let empty = s.radius(empty, Radius::Sm);
        let empty = s
            .border(empty, kit::BorderKind::Subtle)
            .border_dash(5.0, 3.0);
        col()
            .w_full()
            .gap(scale::SPACE_2)
            .padding(scale::SPACE_2)
            .key(format!("board-cards-{}", section.id))
            .child(empty)
    } else {
        let column_key = Rc::clone(&column);
        let column_build = Rc::clone(&column);
        col()
            .w_full()
            .gap(scale::SPACE_2)
            .padding(scale::SPACE_2)
            .key(format!("board-cards-{}", section.id))
            .growth(GrowthSpec::default())
            .virtual_keep_mounted_up_to(24)
            .virtual_rows_key_with(
                card_count,
                if compact { 144.0 } else { 136.0 },
                move |_s: &S, index, emit| match column_key.tasks.get(index) {
                    Some(task) => stack_key("task-card-", &task.id, emit),
                    None => stack_index_key("task-card-missing-", index, emit),
                },
                move |s: &S, index| {
                    let Some(task) = column_build.tasks.get(index) else {
                        return col().w_full().h(0.0);
                    };
                    let state = s.projects();
                    let Some(ws) = state.workspace.as_ref() else {
                        return col().w_full().h(0.0);
                    };
                    task_card::<S>(s, ws, &tokens, task, &column_build.tasks, index, compact)
                },
            )
    };
    col_el = col_el.child(
        col()
            .w_full()
            .min_h(0.0)
            .grow(1.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(cards),
    );
    if ws.permissions.edit_tasks && !ws.archived() {
        let section_id = section.id.clone();
        col_el = col_el.child(
            row()
                .w_full()
                .px(scale::SPACE_2)
                .py(scale::SPACE_2)
                .gap(scale::SPACE_1)
                .items_center()
                .border_sides([1.0, 0.0, 0.0, 0.0], t.border_subtle)
                .child(
                    icon_button(&s, icons::PLUS, format!("Add task to {}", section.name))
                        .size(
                            if compact { 32.0 } else { 28.0 },
                            if compact { 32.0 } else { 28.0 },
                        )
                        .key(format!("add-task-{}", section.id))
                        .label(format!("Add task to {}", section.name))
                        .on_press(move |s: &mut S| {
                            s.apply_action(ProjectsAction::SetNewTaskSection(section_id.clone()));
                            s.apply_action(ProjectsAction::OpenOverlay(Overlay::NewTask));
                        }),
                )
                .child(
                    text("Add task…")
                        .font(s.ui(12.5, 400.0))
                        .color(t.text_tertiary),
                ),
        );
    } else {
        col_el = col_el.child(
            row()
                .w_full()
                .px(10.0)
                .py(8.0)
                .border_sides([1.0, 0.0, 0.0, 0.0], t.border_subtle)
                .child(
                    text("Read-only")
                        .font(s.ui(11.5, 400.0))
                        .color(t.text_tertiary),
                ),
        );
    }
    col_el
}

pub(crate) fn desktop_board<S: ProjectsHost>(
    host: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
) -> El {
    let state = host.projects();
    let s = kit_style(t, false);
    let columns: Vec<Rc<crate::selectors::BoardColumn>> = ws
        .board_columns(state.viewer_id.as_deref(), &state.today)
        .into_iter()
        .map(Rc::new)
        .collect();
    let mut row_el = row()
        .key("task-board")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .min_w(0.0)
        .px(scale::SPACE_4)
        .py(scale::SPACE_3)
        .gap(scale::SPACE_3)
        .scroll_x();
    for column in &columns {
        row_el = row_el.child(board_column::<S>(ws, t, Rc::clone(column), false));
    }
    if ws.permissions.manage_sections && !ws.archived() {
        let count = ws.view.sections.len();
        let add_col = Button::new("Add column")
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .leading(icons::PLUS)
            .build(&s)
            .key("board-add-column")
            .label("Add column")
            .w(220.0)
            .h(40.0)
            .fill(t.surface_0)
            .border(1.1, t.border_strong)
            .border_dash(5.0, 3.0)
            .on_press(move |s: &mut S| {
                s.apply_action(ProjectsAction::CreateSection {
                    name: format!("Section {}", count + 1),
                    kind: SectionKind::Todo as i32,
                });
            });
        row_el = row_el.child(add_col);
    }
    row_el
}

pub(crate) fn mobile_board<S: ProjectsHost>(
    host: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
) -> El {
    let state = host.projects();
    let s = kit_style(t, true);
    let columns: Vec<Rc<crate::selectors::BoardColumn>> = ws
        .board_columns(state.viewer_id.as_deref(), &state.today)
        .into_iter()
        .map(Rc::new)
        .collect();
    if columns.is_empty() {
        return empty_state(
            &s,
            Some(icons::LIST),
            "No sections yet",
            Some("Add a section to start organizing tasks."),
            None,
            EmptySize::Sm,
        );
    }
    let index = state.mobile_column.min(columns.len() - 1);
    let total = columns.len();
    let mut pager = row()
        .key("board-pager")
        .w_full()
        .px(scale::SPACE_3)
        .py(scale::SPACE_2)
        .gap(scale::SPACE_2)
        .items_center();
    let prev = kit_button(&s, "Prev", ButtonVariant::Secondary, ButtonSize::Sm)
        .key("board-pager-prev")
        .label("Previous column")
        .h(40.0)
        .opacity(if index > 0 { 1.0 } else { 0.45 })
        .on_press(move |s: &mut S| {
            s.apply_action(ProjectsAction::PageMobileColumn(-1));
        });
    let label = text(format!("Column {} of {}", index + 1, total))
        .key("board-pager-label")
        .font(s.mono_label())
        .color(t.text_tertiary)
        .grow(1.0);
    let next = kit_button(&s, "Next", ButtonVariant::Secondary, ButtonSize::Sm)
        .key("board-pager-next")
        .label("Next column")
        .h(40.0)
        .opacity(if index + 1 < total { 1.0 } else { 0.45 })
        .on_press(move |s: &mut S| {
            s.apply_action(ProjectsAction::PageMobileColumn(1));
        });
    pager = pager.child(prev).child(label).child(next);
    col()
        .key("task-board-mobile")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .child(pager)
        .child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .px(scale::SPACE_3)
                .pb(scale::SPACE_3)
                .child(board_column::<S>(ws, t, Rc::clone(&columns[index]), true)),
        )
}

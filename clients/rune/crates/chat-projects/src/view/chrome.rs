use super::*;

pub(crate) fn task_search_field<S: ProjectsHost>(host: &S, t: &ChatTokens, s: &Style) -> El {
    let state = host.projects();
    let search_input = text_input(&state.drafts.task_search, t.body())
        .key("task-search-input")
        .label("Search tasks")
        .placeholder("Search tasks", t.text_tertiary)
        .color(t.text_primary)
        .w_full()
        .h_full()
        .on_edit(|s: &mut S| &mut s.projects_mut().drafts.task_search)
        .on_submit(|s: &mut S, _tx: &mut rune::Tx| {
            s.apply_action(ProjectsAction::ApplyTaskSearch);
        });
    kit::Field::new(search_input).build(s)
}

pub(crate) fn project_search_field<S: ProjectsHost>(host: &S, t: &ChatTokens, s: &Style) -> El {
    let state = host.projects();
    let search_input = text_input(&state.drafts.project_search, t.body())
        .key("projects-search-input")
        .label("Search projects")
        .placeholder("Search projects", t.text_tertiary)
        .color(t.text_primary)
        .w_full()
        .h_full()
        .on_edit(|s: &mut S| &mut s.projects_mut().drafts.project_search);
    kit::Field::new(search_input).build(s)
}

pub(crate) fn chip(t: &ChatTokens, label: impl Into<String>, active: bool) -> El {
    let s = kit_style(t, false);
    let c = segment_item(&s, label, active);
    if active {
        c.border(1.0, t.accent_border).fill(t.accent_soft)
    } else {
        c.border(1.0, t.border_subtle).fill(t.surface_1)
    }
}

pub(crate) fn banner(
    t: &ChatTokens,
    key: &str,
    message: &str,
    bg: rune::Color,
    fg: rune::Color,
) -> El {
    let s = kit_style(t, false);
    let b = row()
        .key(key)
        .role("status")
        .label(message)
        .w_full()
        .px(scale::SPACE_4)
        .py(scale::SPACE_2)
        .gap(scale::SPACE_2)
        .items_center()
        .fill(bg)
        .child(text(message).font(t.body()).color(fg).wrap());
    s.border(s.radius(b, Radius::Sm), kit::BorderKind::Subtle)
}

pub(crate) fn centered_page(key: &str, t: &ChatTokens, compact: bool, content: El) -> El {
    let inner = col()
        .key(format!("{key}-inner"))
        .w_full()
        .max_w(860.0)
        .gap(scale::SPACE_3)
        .px(if compact {
            scale::SPACE_3
        } else {
            scale::SPACE_6
        })
        .py(if compact {
            scale::SPACE_3
        } else {
            scale::SPACE_5
        })
        .child(content);
    col()
        .key(key)
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .fill(t.surface_0)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .child(row().w_full().justify_center().items_start().child(inner))
}

pub(crate) fn nav_bar<S: ProjectsHost>(host: &S, t: &ChatTokens, compact: bool) -> El {
    let state = host.projects();
    let s = kit_style(t, compact);
    let home_active = matches!(state.route, ProjectsRoute::Home);
    let my_active = matches!(state.route, ProjectsRoute::MyTasks);
    let mut actions: Vec<El> = Vec::new();
    let mut home = if compact {
        icon_button(&s, icons::FOLDER, "Projects home").size(32.0, 32.0)
    } else {
        Button::new("Projects home")
            .variant(if home_active {
                ButtonVariant::Secondary
            } else {
                ButtonVariant::Ghost
            })
            .size(ButtonSize::Sm)
            .build(&s)
    };
    home = home
        .key("nav-projects-home")
        .label("Projects home")
        .on_press(|s: &mut S| {
            s.apply_action(ProjectsAction::Navigate(ProjectsRoute::Home));
            s.refresh();
        });
    if home_active && !compact {
        home = home.border(1.0, t.accent_border);
    }
    actions.push(home);
    let mut my = if compact {
        icon_button(&s, icons::USERS, "My tasks").size(32.0, 32.0)
    } else {
        Button::new("My tasks")
            .variant(if my_active {
                ButtonVariant::Secondary
            } else {
                ButtonVariant::Ghost
            })
            .size(ButtonSize::Sm)
            .build(&s)
    };
    my = my
        .key("nav-projects-my-tasks")
        .label("My tasks")
        .on_press(|s: &mut S| {
            s.apply_action(ProjectsAction::Navigate(ProjectsRoute::MyTasks));
            s.refresh();
        });
    if my_active && !compact {
        my = my.border(1.0, t.accent_border);
    }
    actions.push(my);
    if !compact {
        actions.push(
            Button::new("New project")
                .variant(ButtonVariant::Primary)
                .size(ButtonSize::Sm)
                .leading(icons::PLUS)
                .build(&s)
                .key("projects-new-button")
                .label("New project")
                .on_press(|s: &mut S| {
                    s.apply_action(ProjectsAction::OpenOverlay(Overlay::NewProject));
                }),
        );
    } else {
        actions.push(
            Button::new("New")
                .variant(ButtonVariant::Primary)
                .size(ButtonSize::Sm)
                .leading(icons::PLUS)
                .build(&s)
                .key("projects-new-button")
                .label("New project")
                .h(32.0)
                .on_press(|s: &mut S| {
                    s.apply_action(ProjectsAction::OpenOverlay(Overlay::NewProject));
                }),
        );
    }
    let unread = state.unread_notifications;
    let bell = if unread > 0 {
        Button::new(format!("{unread}"))
            .variant(ButtonVariant::Subtle)
            .size(ButtonSize::Sm)
            .leading(icons::BELL)
            .build(&s)
            .key("nav-projects-notifications")
            .label("Notifications")
            .h(32.0)
            .on_press(|s: &mut S| {
                s.apply_action(ProjectsAction::OpenOverlay(Overlay::Notifications));
                let workspace_id = s.projects().workspace_id.clone();
                s.queue_command(crate::controller::ProjectsCommand::LoadNotifications {
                    workspace_id,
                });
            })
    } else {
        icon_button(&s, icons::BELL, "Notifications")
            .size(32.0, 32.0)
            .key("nav-projects-notifications")
            .on_press(|s: &mut S| {
                s.apply_action(ProjectsAction::OpenOverlay(Overlay::Notifications));
                let workspace_id = s.projects().workspace_id.clone();
                s.queue_command(crate::controller::ProjectsCommand::LoadNotifications {
                    workspace_id,
                });
            })
    };
    actions.push(bell);
    let header = page_header(&s, "Projects", None, actions);
    col()
        .key("projects-nav")
        .w_full()
        .px(if compact {
            scale::SPACE_3
        } else {
            scale::SPACE_4
        })
        .py(scale::SPACE_2)
        .fill(t.surface_0)
        .border_sides([0.0, 0.0, 1.0, 0.0], t.border_subtle)
        .child(header)
}

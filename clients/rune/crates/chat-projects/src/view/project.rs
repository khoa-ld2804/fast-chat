use super::*;

/* ------------------------------ Project workspace ------------------------------ */

pub(crate) fn project_view<S: ProjectsHost>(host: &S, t: &ChatTokens, compact: bool) -> El {
    let state = host.projects();
    let Some(ws) = state.workspace.as_ref() else {
        let s = kit_style(t, compact);
        return empty_state(
            &s,
            Some(icons::FOLDER),
            "Loading project…",
            Some("Fetching project workspace."),
            None,
            EmptySize::Md,
        );
    };
    let s = kit_style(t, compact);
    let detail_open = ws.selected_task_id.is_some();
    let mut root = col().key("project-workspace").w_full().h_full().min_h(0.0);
    root = root.child(project_header(host, ws, t, compact));
    if ws.archived() {
        root = root.child(banner(
            t,
            "archived-banner",
            "This project is archived and read-only.",
            t.surface_2,
            t.warning,
        ));
    }
    if let Some(error) = &ws.error {
        root = root.child(banner(
            t,
            "project-error-banner",
            &error.message,
            t.danger_soft,
            t.danger,
        ));
    }
    if let Some(conflict) = &ws.conflict {
        let mut conflict_row = row()
            .key("conflict-banner")
            .role("alert")
            .label(conflict.message.clone())
            .w_full()
            .px(scale::SPACE_4)
            .py(scale::SPACE_2)
            .gap(scale::SPACE_2)
            .items_center()
            .fill(t.danger_soft)
            .child(
                text(&conflict.message)
                    .font(s.ui(12.5, 450.0))
                    .color(t.danger)
                    .grow(1.0)
                    .wrap(),
            );
        if conflict.can_reload {
            conflict_row = conflict_row.child(
                kit_button(&s, "Show latest", ButtonVariant::Secondary, ButtonSize::Sm)
                    .key("conflict-reload")
                    .on_press(|s: &mut S| {
                        let projects = s.projects_mut();
                        projects.apply_action(ProjectsAction::RequestReloadLatest);
                        projects.apply_action(ProjectsAction::ClearConflict);
                        if let Some(ws) = projects.workspace.as_ref() {
                            let project_id = ws.project_id();
                            let after_seq = ws.sequencer.seq();
                            projects.pending_commands.push(
                                crate::controller::ProjectsCommand::SyncProject {
                                    project_id,
                                    after_seq,
                                },
                            );
                        }
                    }),
            );
        }
        root = root.child(s.border(s.radius(conflict_row, Radius::Sm), kit::BorderKind::Subtle));
    }
    if !ws.outbox.is_empty() {
        let outbox = format!("{} queued change(s)", ws.outbox.len());
        root = root.child(banner(
            t,
            "outbox-badge",
            &outbox,
            t.surface_2,
            t.text_secondary,
        ));
    }
    root = root.child(filter_bar::<S>(host, ws, t, compact));
    let body: El = if compact && detail_open {
        task_detail_panel(host, ws, t, true)
    } else if compact {
        if ws.view_kind == ProjectViewKind::Board {
            mobile_board(host, ws, t)
        } else {
            match ws.view_kind {
                ProjectViewKind::List => list_view(host, ws, t, true),
                ProjectViewKind::Timeline => timeline_placeholder(ws, t),
                ProjectViewKind::Activity => activity_view(ws, t),
                _ => list_view(host, ws, t, true),
            }
        }
    } else if detail_open {
        row()
            .key("project-split")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .min_h(0.0)
                    .child(match ws.view_kind {
                        ProjectViewKind::Board => desktop_board(host, ws, t),
                        ProjectViewKind::List => list_view(host, ws, t, false),
                        ProjectViewKind::Timeline => timeline_placeholder(ws, t),
                        ProjectViewKind::Activity => activity_view(ws, t),
                        ProjectViewKind::MyTasks => list_view(host, ws, t, false),
                    }),
            )
            .child(
                col()
                    .w(400.0)
                    .max_w(400.0)
                    .min_w(0.0)
                    .h_full()
                    .min_h(0.0)
                    .fill(t.surface_1)
                    .child(task_detail_panel(host, ws, t, false)),
            )
    } else {
        match ws.view_kind {
            ProjectViewKind::Board => desktop_board(host, ws, t),
            ProjectViewKind::List => list_view(host, ws, t, false),
            ProjectViewKind::Timeline => timeline_placeholder(ws, t),
            ProjectViewKind::Activity => activity_view(ws, t),
            ProjectViewKind::MyTasks => list_view(host, ws, t, false),
        }
    };
    root = root.child(
        col()
            .key("project-content")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .child(body),
    );
    root
}

pub(crate) fn project_header<S: ProjectsHost>(
    host: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let state = host.projects();
    let Some(project) = ws.project() else {
        return row().key("project-header").w_full();
    };
    let s = kit_style(t, compact);
    let private = project.visibility == chat_core::proto::ProjectVisibility::Private as i32;
    let archived = ws.archived();
    let mut header = col()
        .key("project-header")
        .w_full()
        .px(if compact {
            scale::SPACE_3
        } else {
            scale::SPACE_4
        })
        .py(if compact { scale::SPACE_2 } else { 6.0 })
        .gap(scale::SPACE_2)
        .fill(t.surface_0)
        .border_sides([0.0, 0.0, 1.0, 0.0], t.border_subtle);

    let mut top = row()
        .w_full()
        .gap(scale::SPACE_2)
        .items_center()
        .flex_wrap()
        .child(
            Tooltip::label("Back to projects")
                .side(TooltipSide::Bottom)
                .attach(
                    icon_button(&s, icons::ARROW_LEFT, "Back to projects")
                        .size(
                            if compact { 32.0 } else { 30.0 },
                            if compact { 32.0 } else { 30.0 },
                        )
                        .key("project-back")
                        .label("Back to projects"),
                )
                .on_press(|s: &mut S| s.apply_action(ProjectsAction::CloseProject)),
        )
        .child(kit::kbd(&s, project.key.clone()))
        .child(
            text(&project.name)
                .key("project-title")
                .font(s.display(if compact { 18.0 } else { 19.0 }, 700.0))
                .color(t.text_primary)
                .grow(1.0)
                .min_w(0.0)
                .truncate(),
        );
    if private {
        top = top.child(badge(&s, "Private", Tone::Neutral));
    }
    if archived {
        top = top.child(badge(&s, "Archived", Tone::Neutral));
    }
    if !compact && !ws.members.is_empty() {
        let names: Vec<String> = ws
            .members
            .iter()
            .take(3)
            .map(|m| {
                if m.display_name.is_empty() {
                    "?".into()
                } else {
                    initials_of(&m.display_name)
                }
            })
            .collect();
        let refs: Vec<&str> = names.iter().map(|s| s.as_str()).collect();
        let extra = ws.members.len().saturating_sub(refs.len()) as u32;
        top = top.child(kit::avatar_stack(&s, &refs, extra));
    }

    // Task search input (real Rune text field inside the kit Field shell).
    if !compact {
        top = top.child(
            row()
                .w(208.0)
                .child(task_search_field(host, t, &s))
                .key("task-search-field"),
        );
    }
    if ws.permissions.edit_tasks {
        top = top.child(
            Button::new(if compact { "New" } else { "New task" })
                .variant(ButtonVariant::Primary)
                .size(ButtonSize::Sm)
                .leading(icons::PLUS)
                .build(&s)
                .key("new-task-button")
                .label("New task")
                .on_press(|s: &mut S| {
                    s.apply_action(ProjectsAction::OpenOverlay(Overlay::NewTask))
                }),
        );
    }
    if ws.permissions.manage_project {
        top = top.child(
            Tooltip::label("Project settings")
                .side(TooltipSide::Bottom)
                .attach(
                    icon_button(&s, icons::SETTINGS, "Project settings")
                        .size(30.0, 30.0)
                        .key("project-settings-button")
                        .label("Project settings"),
                )
                .on_press(|s: &mut S| {
                    s.apply_action(ProjectsAction::OpenOverlay(Overlay::Settings))
                }),
        );
    }
    if state.unread_notifications > 0 && !compact {
        top = top.child(
            Tooltip::label("Notifications")
                .side(TooltipSide::Bottom)
                .attach(
                    icon_button(&s, icons::BELL, "Notifications")
                        .size(30.0, 30.0)
                        .key("project-notifications")
                        .label("Notifications"),
                )
                .on_press(|s: &mut S| {
                    s.apply_action(ProjectsAction::OpenOverlay(Overlay::Notifications));
                    let workspace_id = s.projects().workspace_id.clone();
                    s.queue_command(crate::controller::ProjectsCommand::LoadNotifications {
                        workspace_id,
                    });
                }),
        );
    }
    header = header.child(top);
    if compact {
        header = header.child(
            row()
                .w_full()
                .min_w(0.0)
                .child(task_search_field(host, t, &s))
                .key("task-search-field"),
        );
    }

    // View switcher: Board / List / Timeline segmented tray + Activity toggle
    // (mirrors the web ProjectToolbar).
    let mut views = row()
        .key("project-view-tabs")
        .w_full()
        .gap(scale::SPACE_2)
        .items_center()
        .flex_wrap();
    let mut segments: Vec<El> = Vec::new();
    for (kind, label, key) in [
        (ProjectViewKind::Board, "Board", "view-board"),
        (ProjectViewKind::List, "List", "view-list"),
        (ProjectViewKind::Timeline, "Timeline", "view-timeline"),
    ] {
        let active = ws.view_kind == kind;
        segments.push(
            segment_item(&s, label, active)
                .key(key)
                .role("tab")
                .label(label)
                .checked(active)
                .on_press(move |s: &mut S| {
                    s.apply_action(ProjectsAction::SetProjectView(kind));
                }),
        );
    }
    let activity_active = ws.view_kind == ProjectViewKind::Activity;
    let activity = segment_item(&s, "Activity", activity_active)
        .key("view-activity")
        .role("tab")
        .label("Activity")
        .checked(activity_active)
        .border(
            1.0,
            if activity_active {
                t.accent_border
            } else {
                t.border_subtle
            },
        )
        .fill(if activity_active {
            t.accent_soft
        } else {
            t.surface_1
        })
        .on_press(|s: &mut S| {
            s.apply_action(ProjectsAction::SetProjectView(ProjectViewKind::Activity));
        });
    views = views
        .child(segmented_track(&s, segments).key("project-view-segments"))
        .child(activity);
    header = header.child(views);
    header
}

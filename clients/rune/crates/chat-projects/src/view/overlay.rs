use super::*;

/* ------------------------------ Overlays ------------------------------ */

pub(crate) fn overlay_view<S: ProjectsHost>(host: &S, t: &ChatTokens, compact: bool) -> El {
    let state = host.projects();
    let s = kit_style(t, compact);
    let title = match state.overlay {
        Overlay::NewProject => "New project",
        Overlay::NewTask => "New task",
        Overlay::Settings => "Project settings",
        Overlay::Members => "Project members",
        Overlay::DeleteProject => "Delete project",
        Overlay::Notifications => "Notifications",
        Overlay::None => "",
    };
    let mut description: Option<String> = None;
    let mut body: Vec<El> = Vec::new();
    let mut footer: Vec<El> = Vec::new();
    match state.overlay {
        Overlay::NewProject => {
            description = Some(
                "Create a project to organize tasks, sections, and labels with your workspace."
                    .into(),
            );
            let name = text_input(&state.drafts.new_project_name, t.body())
                .key("new-project-name")
                .label("Project name")
                .placeholder("Project name", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .h_full()
                .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_project_name);
            body.push(field(&s, "Project name", name, None, false));
            let key_input = text_input(&state.drafts.new_project_key, t.body())
                .key("new-project-key")
                .label("Project key")
                .placeholder("Key (optional, e.g. OPS)", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .h_full()
                .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_project_key);
            body.push(field(&s, "Key", key_input, None, false));
            let desc = text_input(&state.drafts.new_project_description, t.body())
                .key("new-project-description")
                .label("Description")
                .placeholder("Description", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .min_h(72.0)
                .padding(scale::SPACE_2)
                .radius(scale::RADIUS_MD)
                .fill(t.surface_inset)
                .border(1.0, t.border_subtle)
                .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_project_description);
            body.push(
                col()
                    .w_full()
                    .gap(3.0)
                    .child(
                        text("Description")
                            .font(s.ui(12.5, 560.0))
                            .color(t.text_primary),
                    )
                    .child(desc),
            );
            footer.push(
                kit_button(&s, "Cancel", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key("new-project-cancel")
                    .on_press(|s: &mut S| s.apply_action(ProjectsAction::CloseOverlay)),
            );
            if state.pending_project_create.is_some() {
                footer.push(kit::meta_text(&s, "Creating…"));
            } else {
                footer.push(
                    kit_button(&s, "Create project", ButtonVariant::Primary, ButtonSize::Sm)
                        .key("new-project-submit")
                        .on_press(|s: &mut S| s.apply_action(ProjectsAction::SubmitNewProject)),
                );
            }
        }
        Overlay::NewTask => {
            if let Some(ws) = state.workspace.as_ref() {
                let mut sections = ws.sections();
                sections.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
                let mut sec_row = row()
                    .key("new-task-sections")
                    .w_full()
                    .gap(scale::SPACE_1)
                    .items_center()
                    .flex_wrap();
                for section in sections {
                    let active = state.drafts.new_task_section.as_deref()
                        == Some(section.id.as_str())
                        || (state.drafts.new_task_section.is_none()
                            && section.kind == SectionKind::Todo as i32);
                    let id = section.id.clone();
                    sec_row = sec_row.child(
                        segment_item(&s, section.name.clone(), active)
                            .key(format!("new-task-section-{}", section.id))
                            .role("radio")
                            .label(section.name.clone())
                            .checked(active)
                            .on_press(move |s: &mut S| {
                                s.apply_action(ProjectsAction::SetNewTaskSection(id.clone()));
                            }),
                    );
                }
                body.push(segmented_track(&s, vec![sec_row]));
            }
            let title_input = text_input(&state.drafts.new_task_title, t.body())
                .key("new-task-title")
                .label("Task title")
                .placeholder("Task title", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .h_full()
                .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_task_title);
            body.push(field(&s, "Task title", title_input, None, false));
            let desc = text_input(&state.drafts.new_task_description, t.body())
                .key("new-task-description")
                .label("Task description")
                .placeholder("Description", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .min_h(72.0)
                .padding(scale::SPACE_2)
                .radius(scale::RADIUS_MD)
                .fill(t.surface_inset)
                .border(1.0, t.border_subtle)
                .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_task_description);
            body.push(
                col()
                    .w_full()
                    .gap(3.0)
                    .child(
                        text("Description")
                            .font(s.ui(12.5, 560.0))
                            .color(t.text_primary),
                    )
                    .child(desc),
            );
            let due_input = text_input(&state.drafts.new_task_due, t.body())
                .key("new-task-due")
                .label("Due date YYYY-MM-DD")
                .placeholder("Due date YYYY-MM-DD", t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .h_full()
                .on_edit(|s: &mut S| &mut s.projects_mut().drafts.new_task_due);
            body.push(field(&s, "Due date", due_input, None, false));
            footer.push(
                kit_button(&s, "Cancel", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key("new-task-cancel")
                    .on_press(|s: &mut S| s.apply_action(ProjectsAction::CloseOverlay)),
            );
            if state.pending_task_create.is_some() {
                footer.push(kit::meta_text(&s, "Adding…"));
            } else {
                footer.push(
                    kit_button(&s, "Create task", ButtonVariant::Primary, ButtonSize::Sm)
                        .key("new-task-submit")
                        .on_press(|s: &mut S| s.apply_action(ProjectsAction::SubmitNewTask)),
                );
            }
        }
        Overlay::Settings => {
            if let Some(ws) = state.workspace.as_ref() {
                if let Some(project) = ws.project() {
                    description = Some(format!(
                        "{} · key {} · visibility {}",
                        project.name,
                        project.key,
                        match chat_core::proto::ProjectVisibility::try_from(project.visibility) {
                            Ok(chat_core::proto::ProjectVisibility::Private) => "Private",
                            Ok(chat_core::proto::ProjectVisibility::Workspace) => "Workspace",
                            _ => "Unspecified",
                        }
                    ));
                }
                if ws.permissions.manage_sections {
                    let mut label_rows: Vec<El> = Vec::new();
                    for label in ws.labels() {
                        let id = label.id.clone();
                        label_rows.push(
                            row()
                                .key(format!("label-row-{}", label.id))
                                .w_full()
                                .gap(scale::SPACE_2)
                                .items_center()
                                .child(label_chip(
                                    &s,
                                    label.name.clone(),
                                    label_tone(label.tone),
                                    true,
                                ))
                                .child(el().grow(1.0))
                                .child(
                                    kit_button(
                                        &s,
                                        "Delete label",
                                        ButtonVariant::Ghost,
                                        ButtonSize::Sm,
                                    )
                                    .key(format!("label-delete-{}", label.id))
                                    .h(26.0)
                                    .on_press(
                                        move |s: &mut S| {
                                            s.apply_action(ProjectsAction::DeleteLabel(id.clone()));
                                        },
                                    ),
                                ),
                        );
                    }
                    if label_rows.is_empty() {
                        body.push(kit::meta_text(&s, "No labels yet."));
                    } else {
                        body.push(settings_section(
                            &s,
                            "Labels",
                            Some("Labels available on tasks in this project."),
                            label_rows,
                        ));
                    }
                }
                let archived = ws.archived();
                let archive_control = if ws.permissions.manage_project {
                    Some(
                        kit_button(
                            &s,
                            if archived { "Unarchive" } else { "Archive" },
                            ButtonVariant::Secondary,
                            ButtonSize::Sm,
                        )
                        .key("project-archive-toggle")
                        .on_press(move |s: &mut S| {
                            s.apply_action(ProjectsAction::ArchiveProject(!archived));
                        }),
                    )
                } else {
                    None
                };
                body.push(settings_row(
                    &s,
                    "Archive project",
                    Some("Archived projects are read-only and hidden from active lists."),
                    archive_control,
                    false,
                ));
                if ws.permissions.delete_project {
                    body.push(
                        kit_button(&s, "Delete project…", ButtonVariant::Ghost, ButtonSize::Sm)
                            .key("project-delete-open")
                            .on_press(|s: &mut S| {
                                s.apply_action(ProjectsAction::OpenOverlay(Overlay::DeleteProject));
                            }),
                    );
                }
            } else {
                body.push(kit::meta_text(&s, "No project loaded."));
            }
            footer.push(
                kit_button(&s, "Close", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key("settings-close")
                    .on_press(|s: &mut S| s.apply_action(ProjectsAction::CloseOverlay)),
            );
        }
        Overlay::Members => {
            if let Some(ws) = state.workspace.as_ref() {
                for member in &ws.members {
                    body.push(member_row(t, member));
                }
                if ws.members.is_empty() {
                    body.push(kit::meta_text(&s, "No members loaded."));
                }
            }
            footer.push(
                kit_button(&s, "Close", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key("members-close")
                    .on_press(|s: &mut S| s.apply_action(ProjectsAction::CloseOverlay)),
            );
        }
        Overlay::DeleteProject => {
            if let Some(ws) = state.workspace.as_ref() {
                let key = ws.project().map(|p| p.key.clone()).unwrap_or_default();
                body.push(kit::callout(
                    &s,
                    Tone::Danger,
                    Some("This cannot be undone."),
                    format!("Type {} to confirm deleting this project.", key),
                ));
                let input = text_input(&state.drafts.delete_confirm_key, t.body())
                    .key("delete-project-confirm")
                    .label("Confirm project key")
                    .placeholder(key, t.text_tertiary)
                    .color(t.text_primary)
                    .w_full()
                    .h_full()
                    .on_edit(|s: &mut S| &mut s.projects_mut().drafts.delete_confirm_key);
                body.push(field(&s, "Confirm project key", input, None, false));
            }
            footer.push(
                kit_button(&s, "Cancel", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key("delete-project-cancel")
                    .on_press(|s: &mut S| s.apply_action(ProjectsAction::CloseOverlay)),
            );
            footer.push(
                kit_button(&s, "Delete project", ButtonVariant::Danger, ButtonSize::Sm)
                    .key("delete-project-submit")
                    .on_press(|s: &mut S| s.apply_action(ProjectsAction::DeleteProject)),
            );
        }
        Overlay::Notifications => {
            if state.notifications.is_empty() {
                body.push(empty_state(
                    &s,
                    Some(icons::BELL),
                    "No notifications",
                    Some("Project updates and mentions appear here."),
                    None,
                    EmptySize::Sm,
                ));
            }
            for n in state.notifications.iter().take(30) {
                let unread = n.read_at.is_none();
                body.push(
                    row()
                        .key(format!("notification-{}", n.id))
                        .w_full()
                        .gap(scale::SPACE_2)
                        .items_center()
                        .child(if unread {
                            status_badge(&s, "Unread", Tone::Accent, true)
                        } else {
                            badge(&s, "Read", Tone::Neutral)
                        })
                        .child(
                            text(format!("{} {}", n.project_id, n.task_id))
                                .font(s.ui(12.5, 400.0))
                                .color(t.text_secondary)
                                .grow(1.0)
                                .truncate(),
                        ),
                );
            }
            footer.push(
                kit_button(
                    &s,
                    "Mark all read",
                    ButtonVariant::Secondary,
                    ButtonSize::Sm,
                )
                .key("notifications-mark-all")
                .on_press(|s: &mut S| s.apply_action(ProjectsAction::MarkAllNotificationsRead)),
            );
            footer.push(
                kit_button(&s, "Close", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key("notifications-close")
                    .on_press(|s: &mut S| s.apply_action(ProjectsAction::CloseOverlay)),
            );
        }
        Overlay::None => {}
    }
    let panel = if matches!(state.overlay, Overlay::Settings) {
        kit::dialog_panel(
            &s,
            DialogSize::Lg,
            title,
            description.as_deref(),
            body,
            footer,
        )
    } else {
        let mut inner = col()
            .w_full()
            .gap(scale::SPACE_2)
            .padding(scale::SPACE_4)
            .child(
                text(title)
                    .font(s.display(17.0, 680.0))
                    .color(t.text_primary),
            );
        if let Some(desc) = description.as_deref() {
            inner = inner.child(
                text(desc)
                    .font(s.ui(12.5, 400.0))
                    .color(t.text_secondary)
                    .wrap(),
            );
        }
        for child in body {
            inner = inner.child(child);
        }
        if !footer.is_empty() {
            let mut foot = row()
                .w_full()
                .items_center()
                .justify_end()
                .gap(scale::SPACE_2);
            for child in footer {
                foot = foot.child(child);
            }
            inner = inner.child(foot);
        }
        kit::overlay_panel(&s, if compact { 320.0 } else { 440.0 }, vec![inner])
    }
    .key("projects-overlay")
    .role("dialog")
    .label(title);
    let mut backdrop = col()
        .key("projects-overlay-backdrop")
        .w_full()
        .h_full()
        .center()
        .fill(t.surface_0)
        .child(panel);
    if compact {
        backdrop = backdrop.padding(scale::SPACE_2);
    }
    backdrop
}

pub(crate) fn member_row(t: &ChatTokens, member: &ProjectMember) -> El {
    let name = if member.display_name.is_empty() {
        member.user_id.clone()
    } else {
        member.display_name.clone()
    };
    let role = crate::permissions::ProjectRole::from_proto(member.role);
    let role_label = match role {
        Some(crate::permissions::ProjectRole::Lead) => "LEAD",
        Some(crate::permissions::ProjectRole::Editor) => "EDITOR",
        Some(crate::permissions::ProjectRole::Viewer) => "VIEWER",
        None => "MEMBER",
    };
    row()
        .key(format!("member-row-{}", member.user_id))
        .w_full()
        .gap(scale::SPACE_2)
        .items_center()
        .child(text(name).font(t.body()).color(t.text_primary).grow(1.0))
        .child(chip(t, role_label, false))
}
